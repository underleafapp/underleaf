//! The macOS sidebar material: a real `NSGlassEffectView` (Liquid Glass,
//! macOS 26 and later) composited under the sidebar with GPUI's `NativeView`,
//! so the sidebar sits on the system's own glass while GPUI draws its contents.
//! Older macOS and other platforms keep the window's material (blur or Mica).

use gpui::{App, NativeView, Window};

/// The glass view, or `None` where the system has no `NSGlassEffectView`.
#[cfg(target_os = "macos")]
pub fn sidebar_glass(window: &mut Window, cx: &mut App) -> Option<NativeView> {
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::msg_send;
    use std::ffi::c_void;
    use std::ptr::NonNull;

    let class = AnyClass::get(c"NSGlassEffectView")?;
    // SAFETY: plain AppKit object creation on the main thread, where GPUI builds windows.
    let view: Retained<AnyObject> = unsafe {
        let view: Allocated<AnyObject> = msg_send![class, alloc];
        msg_send![view, init]
    };
    // SAFETY: the pointer is the live glass view, which is in no view hierarchy yet.
    let native = unsafe { NativeView::new(NonNull::from(&*view).cast::<c_void>(), window, cx) }.ok()?;
    // GPUI retains the view; ours can go.
    drop(view);
    Some(native)
}

#[cfg(not(target_os = "macos"))]
pub fn sidebar_glass(_window: &mut Window, _cx: &mut App) -> Option<NativeView> {
    None
}
