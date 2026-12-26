package com.reactnativecommunity.webview;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;

final class PartnerNavigationReply {
    private PartnerNavigationReply() {}

    static <T> boolean approvedBeforeDeadline(
            AtomicReference<T> reply, T pending, T allowed, long deadline, LongSupplier nanoTime)
            throws InterruptedException {
        synchronized (reply) {
            while (!Thread.currentThread().isInterrupted()) {
                long remaining = deadline - nanoTime.getAsLong();
                if (remaining <= 0) return false;
                T result = reply.get();
                if (result != pending) return result == allowed;
                TimeUnit.NANOSECONDS.timedWait(reply, remaining);
            }
        }
        return false;
    }
}
