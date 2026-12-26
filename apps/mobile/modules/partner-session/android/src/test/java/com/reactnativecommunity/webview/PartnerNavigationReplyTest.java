package com.reactnativecommunity.webview;

import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class PartnerNavigationReplyTest {
    private enum Reply { PENDING, ALLOW, DENY }

    private static boolean answer(AtomicReference<Reply> reply, long deadline, AtomicLong clock)
            throws InterruptedException {
        return PartnerNavigationReply.approvedBeforeDeadline(
                reply, Reply.PENDING, Reply.ALLOW, deadline, clock::getAndIncrement);
    }

    @Test public void onlyExplicitTimelyApprovalAllows() throws InterruptedException {
        assertTrue(answer(new AtomicReference<>(Reply.ALLOW), 4, new AtomicLong(2)));
        assertFalse(answer(new AtomicReference<>(Reply.DENY), 4, new AtomicLong(2)));
    }

    @Test public void absentAndLateApprovalsFailClosed() throws InterruptedException {
        var reply = new AtomicReference<>(Reply.PENDING);
        assertFalse(answer(reply, 2, new AtomicLong(1)));
        reply.set(Reply.ALLOW);
        assertFalse(answer(reply, 2, new AtomicLong(2)));
    }

    @Test public void interruptedDecisionDoesNotResume() throws InterruptedException {
        Thread.currentThread().interrupt();
        try {
            assertFalse(answer(new AtomicReference<>(Reply.ALLOW), 4, new AtomicLong(2)));
        } finally {
            Thread.interrupted();
        }
    }
}
