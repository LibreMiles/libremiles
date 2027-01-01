package org.libremiles.partnersession

import android.app.Activity
import android.graphics.Rect
import android.os.Build
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowInsets

internal fun observePartnerKeyboardOverlap(host: View, activity: Activity, onOverlapChanged: (Int) -> Unit) {
  val location = IntArray(2)
  val visibleFrame = Rect()
  var lastOverlap = 0
  val listener = ViewTreeObserver.OnPreDrawListener {
    val keyboardTop = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val ime = host.rootWindowInsets?.getInsets(WindowInsets.Type.ime())
      if (ime == null || ime.bottom == 0) null
      else activity.windowManager.currentWindowMetrics.bounds.bottom - ime.bottom
    } else {
      host.getWindowVisibleDisplayFrame(visibleFrame)
      visibleFrame.bottom
    }

    // The modal dialog can extend below the IME even with adjustResize.
    // Measure its WebView host and only reserve space for the remaining overlap.
    host.getLocationOnScreen(location)
    val overlap = if (keyboardTop == null) 0 else {
      (location[1] + host.height - keyboardTop).coerceIn(0, host.height)
    }
    if (overlap != lastOverlap) {
      lastOverlap = overlap
      onOverlapChanged(overlap)
    }
    true
  }
  host.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
    override fun onViewAttachedToWindow(view: View) {
      view.viewTreeObserver.addOnPreDrawListener(listener)
    }

    override fun onViewDetachedFromWindow(view: View) {
      view.viewTreeObserver.removeOnPreDrawListener(listener)
    }
  })
  if (host.isAttachedToWindow) host.viewTreeObserver.addOnPreDrawListener(listener)
}
