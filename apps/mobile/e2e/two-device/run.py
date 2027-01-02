"""Local-only native smoke for one Wallet on two independently signed-in devices."""
import argparse
from contextlib import ExitStack
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
STAGES = [
    ("ios-connect", "ios-connect", {}),
    ("android-mismatch", "android-mismatch", {}),
    ("android-link", "android-link", {}),
    ("ios-refresh", "refresh-partner", {"SIDE": "ios"}),
    ("android-saw-a", "restore-balance", {"SIDE": "android", "BALANCE": "14,600"}),
    ("android-refresh", "refresh-partner", {"SIDE": "android"}),
    ("ios-saw-b", "restore-balance", {"SIDE": "ios", "BALANCE": "15,700"}),
    ("android-disconnect", "android-disconnect", {}),
    ("ios-still-linked", "ios-still-linked", {}),
]
APP = "org.libremiles.smoke"
IMAGE = "system-images;android-35;default;arm64-v8a"


class Blocked(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Blocked(message)


def say(message):
    print(message, flush=True)


def save(path, data):
    tmp = path.with_suffix(".new")
    tmp.write_text(json.dumps(data, indent=2) + "\n")
    tmp.replace(path)


def maestro_failure(text):
    # Never retain raw command output, assertions, element text, or the view tree.
    text = text.lower()
    for tokens, label in [
        (("no space left", "disk full"), "device or host out of space"),
        (("failed to install", "could not install"), "install failed"),
        (("driver startup", "xcuitest", "xctest", "xcrun", "xcodebuild"), "iOS test driver startup or transport"),
        (("connection refused", "unavailable: io exception", "device is offline"), "device connection unavailable"),
        (("could not find app", "app not installed", "unable to launch"), "app launch failed"),
        (("input file", "error parsing", "invalid flow", "could not read"), "flow file rejected"),
        (("assert", "element not found", "not visible"), "UI assertion or element not found"),
        (("timeout", "timed out"), "device or UI timeout"),
    ]:
        if any(token in text for token in tokens):
            return label
    return "unclassified Maestro error"


def run(args, *, timeout=35, capture=False, note=None, cwd=None, stdin=None, report=False):
    """No environment, raw app logs, or command line is copied into evidence."""
    started = time.monotonic()
    with tempfile.TemporaryFile() as stream, tempfile.TemporaryFile() as errors:
        proc = subprocess.Popen(args, stdin=stdin or subprocess.DEVNULL, stdout=stream,
                                stderr=errors, cwd=cwd, start_new_session=True)
        try:
            while True:
                remaining = timeout - (time.monotonic() - started)
                require(remaining > 0, f"{note or Path(args[0]).name}: timed out after {timeout}s")
                try:
                    rc = proc.wait(timeout=min(25, remaining))
                    break
                except subprocess.TimeoutExpired:
                    if note:
                        require(shutil.disk_usage(tempfile.gettempdir()).free > 2 * 1024**3,
                                f"{note}: stopped to preserve the last 2 GiB of temporary disk space")
                        say(f"  {note}: running ({int(time.monotonic() - started)}s elapsed)")
            if rc != 0 and args[0] == "maestro":
                chunks = []
                for f in (stream, errors):
                    f.seek(max(0, f.tell() - 32768))
                    chunks.append(f.read(32768).decode("utf-8", "replace"))
                raise Blocked(f"{note}: Maestro exited {rc}: {maestro_failure(' '.join(chunks))}")
            if rc != 0 and report:
                errors.seek(0)
                # Only these two local tools emit intentionally sanitized diagnostics.
                for line in errors.read(8192).decode("utf-8", "replace").splitlines():
                    if re.fullmatch(r"(?:Wallet checkpoint failed: |\[(?:ios|android) build\] )[a-zA-Z0-9 .,()/_:-]{1,200}", line):
                        say("  " + line)
            require(rc == 0, f"{note or Path(args[0]).name}: exited {rc}")
            if capture:
                stream.seek(0)
                return stream.read().decode("utf-8")
        finally:
            if proc.poll() is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()


def local_docker():
    # Context inspection reads local CLI metadata, without contacting the selected engine.
    explicit = os.getenv("DOCKER_HOST")
    if explicit:
        require(explicit.startswith("unix:///"), "Remote Docker hosts cannot run this local smoke")
    endpoint = run(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
                   capture=True).strip()
    require(endpoint.startswith("unix:///"), "Select a local Unix-socket Docker context before testing")


def preflight():
    require(sys.platform == "darwin" and platform.machine() == "arm64",
            "This local runner requires an Apple silicon Mac.")
    sdk = Path(os.getenv("ANDROID_HOME", str(Path.home() / "Library/Android/sdk")))
    os.environ["ANDROID_HOME"] = str(sdk)
    # Respect supplied tool locations, but use one SDK for avdmanager, emulator, and adb.
    os.environ["PATH"] = os.pathsep.join(map(str, [
        sdk / "cmdline-tools/latest/bin", sdk / "emulator", sdk / "platform-tools",
        os.environ["PATH"], Path.home() / "Library/Android/qa-tools/maestro/bin",
        Path.home() / ".maestro/bin", Path.home() / ".rd/bin",
    ]))
    for exe in ("adb", "emulator", "avdmanager", "maestro", "xcrun", "xcodebuild", "pod",
                "npm", "node", "docker", "rsync", "codesign", "java"):
        require(shutil.which(exe), f"Missing {exe}; see docs/native-release-testing.md")
    require((sdk / IMAGE.replace(";", "/") / "system.img").is_file(),
            f"Install the AOSP Android SDK image {IMAGE} first.")
    require(shutil.disk_usage(tempfile.gettempdir()).free > 16 * 1024**3,
            "Less than 16 GiB free for temporary builds. No device was started.")
    # No outward analytics, custom ADB server/serial, or inherited production configuration.
    for key in list(os.environ):
        if key.startswith(("EXPO_PUBLIC_", "SENTRY_", "SUPABASE_", "DISPOSABLE_", "DB_TEST_")) or key in (
                "ANDROID_SERIAL", "ADB_SERVER_SOCKET", "ANDROID_ADB_SERVER_PORT", "ADB_SERVER_PORT",
                "ANDROID_AVD_HOME", "MAESTRO_DEVICE_ID", "MAESTRO_DRIVER_STARTUP_TIMEOUT"):
            del os.environ[key]
    os.environ.update(MAESTRO_CLI_NO_ANALYTICS="1", MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED="true")
    local_docker()
    runtime_and_type()  # fail before starting Docker/builds if there is no iOS runtime.


def runtime_and_type():
    runtimes = json.loads(run(["xcrun", "simctl", "list", "runtimes", "-j"], capture=True))["runtimes"]
    ios = [r for r in runtimes if r.get("isAvailable") and ".iOS-" in r["identifier"]
           and int(r["version"].split(".")[0]) >= 17]
    for runtime in sorted(ios, key=lambda r: tuple(map(int, r["version"].split("."))), reverse=True):
        types = [d for d in runtime.get("supportedDeviceTypes", []) if d["name"].startswith("iPhone")]
        if types:
            selected = next((d for d in types if d["name"] == "iPhone 17"), types[0])
            return runtime["identifier"], selected["identifier"]
    raise Blocked("No supported iPhone simulator runtime (iOS 17+). Install one in Xcode.")


def fixture():
    scratch = Path(os.environ.get("DB_TEST_WORKDIR", ""))
    require(re.fullmatch(r"libremiles-db-ci\.([A-Za-z0-9]{8})", scratch.name)
            and scratch.is_absolute() and not scratch.is_symlink(), "Not a disposable Supabase stack")
    project = "libremiles_ci_" + scratch.name.rsplit(".", 1)[-1].lower()
    port = (scratch / "api-port").read_text().strip()
    require(port.isdecimal() and 0 < int(port) < 65536 and port != "54321", "Invalid fixture API port")
    url = f"http://127.0.0.1:{port}"
    s = json.loads((scratch / "status.json").read_text())
    require(os.getenv("DB_TEST_PROJECT") == project and s.get("API_URL") == url
            and os.getenv("DISPOSABLE_SUPABASE_URL") == url
            and s.get("PUBLISHABLE_KEY") == os.getenv("DISPOSABLE_SUPABASE_PUBLISHABLE_KEY")
            and bool(s.get("PUBLISHABLE_KEY")), "Supabase fixture markers do not match")


def wait_for(check, timeout, label):
    start = time.monotonic()
    next_log = 25
    while time.monotonic() - start < timeout:
        if check():
            return
        elapsed = int(time.monotonic() - start)
        if elapsed >= next_log:
            say(f"  {label}: waiting ({elapsed}s elapsed)")
            next_log += 25
        time.sleep(2)
    raise Blocked(f"{label}: timed out after {timeout}s")


def free_emulator_port():
    serials = set(re.findall(r"^emulator-(\d+)\s", run(["adb", "devices"], capture=True), re.M))
    for port in range(5556, 5682, 2):
        if str(port) in serials:
            continue
        try:
            with socket.socket() as console, socket.socket() as data:
                console.bind(("127.0.0.1", port))
                data.bind(("127.0.0.1", port + 1))
            return port
        except OSError:
            continue
    raise Blocked("No free dedicated Android emulator port")


def quiet_cleanup(args):
    try:
        run(args, timeout=45)
    except (Blocked, OSError):
        say("  Cleanup could not finish: " + " ".join(map(str, args)))


def new_ios(cleanup, name):
    runtime, model = runtime_and_type()
    udid = run(["xcrun", "simctl", "create", name, model, runtime], capture=True).strip()
    require(str(uuid.UUID(udid)).upper() == udid.upper(), "No new iOS simulator UDID")
    cleanup.callback(quiet_cleanup, ["xcrun", "simctl", "delete", udid])
    run(["xcrun", "simctl", "boot", udid])
    run(["xcrun", "simctl", "bootstatus", udid, "-b"], timeout=240, note="iOS boot")
    devices = json.loads(run(["xcrun", "simctl", "list", "devices", "-j"], capture=True))
    require(any(d["name"] == name and d["udid"] == udid and d["state"] == "Booted"
                for d in devices["devices"].get(runtime, [])), "Unexpected iOS simulator identity")

    return udid


def new_android(temp, cleanup, name):
    avds = temp / "avds"
    avds.mkdir()
    os.environ["ANDROID_AVD_HOME"] = str(avds)
    run(["avdmanager", "create", "avd", "--name", name, "--package", IMAGE,
         "--device", "pixel_6", "--path", str(avds / (name + ".avd"))], timeout=120)
    port = free_emulator_port()
    serial = f"emulator-{port}"
    emu = subprocess.Popen(["emulator", "-avd", name, "-port", str(port), "-no-window", "-no-audio",
                            "-no-snapshot", "-no-boot-anim", "-gpu", "swiftshader_indirect"],
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           start_new_session=True)
    def stop_ours():
        if emu.poll() is None:
            emu.terminate()
            try:
                emu.wait(timeout=20)
            except subprocess.TimeoutExpired:
                emu.kill()
                emu.wait(timeout=15)
    cleanup.callback(stop_ours)

    def booted():
        require(emu.poll() is None, "Dedicated Android emulator exited during boot")
        try:
            return run(["adb", "-s", serial, "shell", "getprop", "sys.boot_completed"],
                       capture=True, timeout=6).strip() == "1"
        except Blocked:
            return False
    wait_for(booted, 300, "Android boot")
    avd_name = run(["adb", "-s", serial, "emu", "avd", "name"], capture=True).splitlines()
    require(avd_name and avd_name[0] == name and serial != "emulator-5554", "Unexpected Android device")
    return serial


def assert_maestro_junit(path, device, name, side):
    suites = list(ET.parse(path).iter("testsuite"))
    require(len(suites) == 1, "Missing single-device Maestro report")
    suite = suites[0]
    observed = suite.get("device", "")
    # Maestro reports the AVD name for Android, and includes the UDID in the iOS label.
    correct_device = (observed == name if side == "android" else device in observed and name in observed)
    cases = suite.findall("testcase")
    require(correct_device and len(cases) == 1 and cases[0].get("status") == "SUCCESS" and
            suite.get("tests") == "1" and suite.get("failures") == "0" and suite.get("errors", "0") == "0",
            "Maestro did not confirm a pass on the requested device")


def failed_step(directory, flow):
    """Extract a command index/type and only selectors known in the checked-in flow."""
    selectors = (HERE / "flows" / (flow + ".yaml")).read_text()
    for path in directory.rglob("commands*.json"):
        try:
            commands = json.loads(path.read_text())
            for entry in reversed(commands):
                meta = entry["metadata"]
                if meta["status"] != "FAILED":
                    continue
                n = meta.get("sequenceNumber")
                if not isinstance(n, int):
                    continue
                kind = next(iter(entry["command"]), "")
                kind = kind if kind in {"tapOnElement", "assertConditionCommand", "launchAppCommand",
                    "runFlowCommand", "scrollUntilVisible", "inputTextCommand"} else "command"
                encoded = json.dumps(entry["command"], ensure_ascii=False)
                ids = re.findall(r'"idRegex":\s*"([a-z0-9-]+)"', encoded)
                known = next((v for v in ids if ("id: " + v) in selectors), None)
                return f"command {n}: {kind}" + (f" ({known})" if known else "")
        except (ValueError, KeyError, IndexError, TypeError, OSError):
            continue
    return None


def junit(path, label, passed, elapsed):
    # A failed raw JUnit may include the entire native view hierarchy; keep only the verdict.
    suite = ET.Element("testsuite", name=label, tests="1", failures="0" if passed else "1")
    case = ET.SubElement(suite, "testcase", name=label, time=f"{elapsed:.2f}")
    if not passed:
        ET.SubElement(case, "failure", message="See status.json for the failed phase")
    ET.ElementTree(suite).write(path, encoding="UTF-8", xml_declaration=True)


def inspect_seconds():
    value = os.getenv("TWO_DEVICE_INSPECT_SECONDS", "0")
    require(value.isdecimal() and int(value) <= 300, "TWO_DEVICE_INSPECT_SECONDS must be 0..300")
    return int(value)


def cloud_check(stage, checkpoints, report, retry):
    args = ["node", HERE / "checkpoint.mjs", stage, checkpoints]
    try:
        run(args, timeout=60, note=stage, report=True)
    except Blocked as error:
        hold = inspect_seconds()
        if not hold:
            raise
        marker = report / "retry-checkpoint"
        say(f"  {stage}: {error}; diagnostic window {hold}s. To retry this read-only cloud check once, create {marker}")
        until = time.monotonic() + hold
        while time.monotonic() < until:
            if not marker.is_symlink() and marker.is_file():
                marker.unlink()
                failure_report = checkpoints / (stage + ".failure.json")
                if failure_report.is_file() and not failure_report.is_symlink():
                    failure_report.rename(checkpoints / (stage + ".attempt1.failure.json"))
                retry()
                run(args, timeout=60, note=stage, report=True)
                return
            time.sleep(1)
        raise


def scenarios(temp, out, devices, name, indices=None):
    state = out / "status.json"
    results = (json.loads(state.read_text()) if state.is_file() else
               [dict(stage=s[0], status="queued") for s in STAGES])
    save(state, results)
    for index in (range(len(STAGES)) if indices is None else indices):
        stage, flow, args = STAGES[index]
        side = stage.split("-")[0]
        label = f"[{index + 1}/{len(STAGES)}] {stage}"
        say(f"{label}: Maestro UI ({len(STAGES)-index-1} remaining)")
        started = time.monotonic()
        report = out / stage
        report.mkdir()
        raw = temp / stage
        raw.mkdir()
        results[index].update(status="running", phase="Maestro")
        save(state, results)
        try:
            argv = ["maestro", "--device", devices[side], "test", "--format", "junit",
                    "--output", raw / "result.xml", "--test-output-dir", raw, "--debug-output", raw / "debug"]
            for k, v in args.items():
                argv.extend(["--env", f"{k}={v}"])
            run([*argv, HERE / "flows" / (flow + ".yaml")], timeout=240, note=label, cwd=raw)
            assert_maestro_junit(raw / "result.xml", devices[side], name, side)
            say(f"{label}: checking the Wallet and its history")
            results[index]["phase"] = "cloud checkpoint"
            save(state, results)
            def record_retry():
                results[index]["cloudRetried"] = True
                save(state, results)
            cloud_check(stage, out / "checkpoints", report, record_retry)
            results[index].update(status="passed", phase="complete")
            say(f"{label}: passed")
        except BaseException as error:
            results[index]["status"] = "failed"
            # Only publish diagnostics generated by this runner; never a payload or arbitrary exception.
            if isinstance(error, Blocked):
                results[index]["reason"] = str(error)
            if results[index]["phase"] == "Maestro":
                step = failed_step(raw, flow)
                if step:
                    results[index]["step"] = step
                    say(f"  {label}: {step}")
            raise
        finally:
            results[index]["seconds"] = round(time.monotonic() - started, 1)
            save(state, results)
            junit(report / "results.xml", stage, results[index]["status"] == "passed", results[index]["seconds"])


def execute():
    fixture()
    # This fresh, private directory is the only result retained. No logs, keys, UI dumps or app bundles.
    out = Path(tempfile.mkdtemp(prefix="libremiles-link-results-"))
    say(f"Results: {out}")
    (out / "checkpoints").mkdir()
    save(out / "status.json", [dict(stage=s[0], status="queued") for s in STAGES])
    sha = run(["git", "-C", ROOT, "rev-parse", "HEAD"], capture=True).strip()
    require(re.fullmatch(r"[a-f0-9]{40,64}", sha), "Could not identify tested revision")
    dirty = bool(run(["git", "-C", ROOT, "status", "--porcelain", "--untracked-files=normal"], capture=True))
    progress = {"phase": "starting", "status": "running", "revision": sha, "dirty": dirty, "androidImage": IMAGE}

    def phase(label):
        progress["phase"] = label
        save(out / "run.json", progress)

    try:
        with tempfile.TemporaryDirectory(prefix="libremiles-link-work-") as location, ExitStack() as cleanup:
            tmp = Path(location)
            artifacts = {"ios": tmp / "smoke.app", "android": tmp / "smoke.apk"}
            # Exercise iOS first: don't compile Android if the first durable write cannot be proved.
            devices = {}
            name = "LibreMilesLink_" + uuid.uuid4().hex[:10]
            for side, artifact in artifacts.items():
                phase("building " + side)
                say(f"Building disposable {side} fixture ({0 if side == 'ios' else 1}/9 UI stages complete)")
                with tempfile.TemporaryDirectory(prefix=side + "-", dir=tmp) as build:
                    run(["bash", HERE / "build.sh", side, artifact, build], timeout=2700, note=f"{side} build", report=True)
                phase("provisioning " + side)
                if side == "ios":
                    devices[side] = new_ios(cleanup, name)
                    run(["xcrun", "simctl", "install", devices[side], artifact], timeout=120)
                else:
                    devices[side] = new_android(tmp, cleanup, name)
                    run(["adb", "-s", devices[side], "install", str(artifact)], timeout=120)
                phase("running Maestro and Wallet checks")
                try:
                    scenarios(tmp, out, devices, name, range(1) if side == "ios" else range(1, len(STAGES)))
                except Blocked as error:
                    # Explicitly opt in to a bounded private diagnosis window; no implicit replay of a write.
                    stage_states = json.loads((out / "status.json").read_text())
                    ui_failure = any(r.get("phase") == "Maestro" and r["status"] == "failed" for r in stage_states)
                    delay = inspect_seconds() if ui_failure else 0
                    if delay:
                        say(f"{error}. Holding only the private fixture for {delay}s before teardown.")
                        time.sleep(delay)
                    raise
            phase("cleaning up")
    except BaseException:
        progress["status"] = "failed"
        save(out / "run.json", progress)
        raise
    progress["status"] = "passed"
    phase("complete")
    say(f"PASS: 9/9 two-device checks. Sanitized evidence: {out}")


def main():
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    modes = ap.add_mutually_exclusive_group()
    modes.add_argument("--plan", action="store_true", help="Print the sequence without touching any devices")
    modes.add_argument("--preflight", action="store_true", help="Check installed prerequisites only")
    modes.add_argument("--fixture-phase", action="store_true", help=argparse.SUPPRESS)
    args = ap.parse_args()
    if args.plan:
        for index, (name, _, _) in enumerate(STAGES, 1):
            print(f"[{index}/{len(STAGES)}] {name}")
        return
    if args.fixture_phase:
        return execute()
    inspect_seconds()
    preflight()
    if args.preflight:
        say("Tooling, simulator runtime, AOSP image and temporary disk space found. No devices started.")
        return
    wrapper = ROOT / "supabase/tests/with-local-stack.sh"
    say("Starting a new disposable loopback Supabase project; your existing services are not used.")
    os.execvp("bash", ["bash", str(wrapper), sys.executable, str(HERE / "run.py"), "--fixture-phase"])


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        main()
    except (Blocked, OSError, ValueError, KeyError, ET.ParseError) as error:
        sys.exit(f"Two-device check stopped: {error}")
