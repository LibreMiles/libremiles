"""Fast harness tests: no SDK, Docker, credentials or device required."""
import json
from contextlib import redirect_stdout
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

import run


def native_xml(path, device, success=True):
    tree = ET.Element("testsuites")
    suite = ET.SubElement(tree, "testsuite", tests="1", failures="0" if success else "1", device=device)
    ET.SubElement(suite, "testcase", status="SUCCESS" if success else "FAILED")
    ET.ElementTree(tree).write(path)


class OrchestrationTests(unittest.TestCase):
    def simulate(self, root, fail=None, device_override=None, phased=False):
        raw, out = root / "private", root / "results"
        raw.mkdir()
        out.mkdir()
        (out / "checkpoints").mkdir()
        target = {"ios": "ios-test-uuid", "android": "emulator-5556"}
        calls = []

        def fake(cmd, **kwargs):
            cmd = list(map(str, cmd))
            if cmd[0] == "maestro":
                selected = cmd[cmd.index("--device") + 1]
                self.assertIn(selected, target.values())
                self.assertTrue(Path(cmd[-1]).is_file())
                raw_junit = Path(cmd[cmd.index("--output") + 1])
                observed = "smoke-test" if selected == target["android"] else "smoke-test iOS ios-test-uuid"
                native_xml(raw_junit, device_override or observed)
                # A raw diagnostic must never be copied to retained evidence.
                (raw_junit.parent / "commands.json").write_text("fake debug data")
                calls.append(("maestro", raw_junit.parent.name))
            elif cmd[0] == "node":
                stage = cmd[-2]
                calls.append(("checkpoint", stage))
                if stage == fail:
                    raise run.Blocked("fixture rejected a write")
            else:
                self.fail("Unexpected command " + str(cmd))

        with patch.object(run, "run", side_effect=fake), redirect_stdout(io.StringIO()):
            try:
                if phased:
                    run.scenarios(raw, out, target, "smoke-test", range(1))
                    self.assertEqual(len(calls), 2)
                    run.scenarios(raw, out, target, "smoke-test", range(1, len(run.STAGES)))
                else:
                    run.scenarios(raw, out, target, "smoke-test")
            except run.Blocked:
                if not (fail or device_override):
                    raise
        return calls, out

    def test_all_nine_stages_must_have_native_and_cloud_confirmation(self):
        with tempfile.TemporaryDirectory() as t:
            calls, out = self.simulate(Path(t))
            expected = [s[0] for s in run.STAGES]
            self.assertEqual(calls, [(kind, s) for s in expected for kind in ("maestro", "checkpoint")])
            self.assertEqual([x["status"] for x in json.loads((out/"status.json").read_text())], ["passed"]*9)
            self.assertEqual(len(list(out.rglob("results.xml"))), 9)
            self.assertFalse(list(out.rglob("commands.json")))

    def test_ios_first_run_preserves_the_first_checkpoint_after_android_setup(self):
        with tempfile.TemporaryDirectory() as t:
            calls, out = self.simulate(Path(t), phased=True)
            self.assertEqual(len(calls), 18)
            self.assertEqual([s["status"] for s in json.loads((out / "status.json").read_text())], ["passed"] * 9)

    def test_rejected_cloud_stage_cannot_be_reported_green(self):
        with tempfile.TemporaryDirectory() as t:
            calls, out = self.simulate(Path(t), fail="android-mismatch")
            self.assertEqual(calls[-1], ("checkpoint", "android-mismatch"))
            data = json.loads((out/"status.json").read_text())
            self.assertEqual([x["status"] for x in data], ["passed", "failed"] + ["queued"]*7)
            self.assertEqual(data[1]["phase"], "cloud checkpoint")
            self.assertEqual(ET.parse(out/"android-mismatch/results.xml").getroot().get("failures"), "1")

    def test_passing_maestro_report_from_another_device_is_rejected(self):
        with tempfile.TemporaryDirectory() as t:
            calls, out = self.simulate(Path(t), device_override="someone-else")
            self.assertEqual(calls, [("maestro", "ios-connect")])
            self.assertEqual(json.loads((out/"status.json").read_text())[0]["status"], "failed")

    def test_stages_and_shared_flow_references_are_packaged(self):
        for _, name, _ in run.STAGES:
            flow = run.HERE/"flows"/(name + ".yaml")
            self.assertIn("appId: org.libremiles.smoke", flow.read_text())
            for line in flow.read_text().splitlines():
                if "runFlow: " in line:
                    self.assertTrue((flow.parent / line.split("runFlow: ")[1]).is_file())

    def test_debug_checkpoint_retry_is_explicit_and_never_replays_maestro(self):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t)
            calls, retried = [], []
            def check(args, **_):
                self.assertEqual(args[0], "node")
                calls.append(args)
                if len(calls) == 1:
                    (p / "android-link.failure.json").write_text('{"safe":true}')
                    raise run.Blocked("check failed")
                self.assertFalse((p / "android-link.failure.json").exists())
            (p / "retry-checkpoint").touch()
            with patch.dict(run.os.environ, {"TWO_DEVICE_INSPECT_SECONDS": "1"}), \
                 patch.object(run, "run", side_effect=check), redirect_stdout(io.StringIO()):
                run.cloud_check("android-link", p, p, lambda: retried.append(True))
            self.assertEqual(len(calls), 2)
            self.assertEqual(retried, [True])
            self.assertFalse((p / "retry-checkpoint").exists())
            self.assertTrue((p / "android-link.attempt1.failure.json").is_file())

    def test_failed_step_renders_only_a_checked_in_selector(self):
        with tempfile.TemporaryDirectory() as temp:
            tmp = Path(temp)
            def failure(v):
                (tmp / "commands.json").write_text(json.dumps([{
                    "metadata": {"status": "FAILED", "sequenceNumber": 4},
                    "command": {"tapOnElement": {"selector": {"idRegex": v},
                                                  "text": "untrusted-local-data"}}
                }]))
                return run.failed_step(tmp, "ios-connect")
            self.assertEqual(failure("wallet-first-add"), "command 4: tapOnElement (wallet-first-add)")
            self.assertEqual(failure("untrusted-local-data"), "command 4: tapOnElement")

    def test_diagnostics_do_not_echo_secrets(self):
        hint = run.maestro_failure("Error in xcodebuild. synthetic-test-secret=very-private")
        self.assertEqual(hint, "iOS test driver startup or transport")

    def test_reject_remote_docker_before_connecting_to_engine(self):
        with patch.dict(run.os.environ, {"DOCKER_HOST": "tcp://cloud.example:2376"}), patch.object(run, "run") as cli:
            with self.assertRaises(run.Blocked):
                run.local_docker()
            cli.assert_not_called()
        with patch.dict(run.os.environ, {"DOCKER_HOST": ""}), patch.object(run, "run", return_value="ssh://other-host"):
            with self.assertRaises(run.Blocked):
                run.local_docker()

    def test_setup_failure_records_phase_without_touching_devices(self):
        with tempfile.TemporaryDirectory() as t:
            out = Path(t) / "out"
            out.mkdir()
            def dispatch(command, **_):
                if command[0] == "git":
                    return "f"*40 if "rev-parse" in command else "changed"
                if command[:2] == ["bash", run.HERE / "build.sh"]:
                    raise run.Blocked("failed fixture build")
                self.fail("Unexpected call")
            original = run.tempfile.mkdtemp
            def make_temp(*args, **kwargs):
                return str(out) if kwargs.get("prefix") == "libremiles-link-results-" else original(*args, **kwargs)
            with patch.object(run, "fixture"), patch.object(run.tempfile, "mkdtemp", side_effect=make_temp), \
                 patch.object(run, "run", side_effect=dispatch), patch.object(run, "new_ios") as devices, \
                 redirect_stdout(io.StringIO()):
                with self.assertRaises(run.Blocked):
                    run.execute()
                devices.assert_not_called()
            overall = json.loads((out / "run.json").read_text())
            self.assertEqual((overall["phase"], overall["status"]), ("building ios", "failed"))
            self.assertEqual((overall["revision"], overall["dirty"]), ("f"*40, True))
            self.assertEqual([x["status"] for x in json.loads((out / "status.json").read_text())], ["queued"] * 9)

    def test_preflight_or_plan_dont_change_databases_or_devices(self):
        for option in ("--plan", "--preflight"):
            with patch.object(run.sys, "argv", ["run.py", option]), patch.object(run, "preflight"), \
                 patch.object(run.os, "execvp") as wrapper, redirect_stdout(io.StringIO()):
                run.main()
                wrapper.assert_not_called()


if __name__ == "__main__":
    unittest.main()
