//! The platform's own window material, as main's windows use it: macOS's sidebar
//! material (an `NSVisualEffectView`) and Windows 11's Mica. The material sits
//! behind everything GPUI draws (below the content view), so it never covers the
//! page or takes a click or a key. Elsewhere, and when the person picks Opaque,
//! the window is solid.

use gpui::{Window, WindowBackgroundAppearance};

/// Puts the material behind the window, or takes it away.
pub fn apply(window: &mut Window, on: bool) {
    let on = on && crate::prefs::has_material();
    crate::input_log::log(format!("window material {}", if on { "on" } else { "off" }));
    #[cfg(target_os = "windows")]
    window.set_background_appearance(if on { WindowBackgroundAppearance::MicaBackdrop } else { WindowBackgroundAppearance::Opaque });
    #[cfg(target_os = "macos")]
    {
        window.set_background_appearance(if on { WindowBackgroundAppearance::Transparent } else { WindowBackgroundAppearance::Opaque });
        macos::sidebar_material(window, on);
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = on;
        window.set_background_appearance(WindowBackgroundAppearance::Opaque);
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use gpui::Window;
    use objc2::msg_send;
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyClass, AnyObject};
    use raw_window_handle::RawWindowHandle;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: f64,
        y: f64,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Size {
        width: f64,
        height: f64,
    }
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Rect {
        origin: Point,
        size: Size,
    }
    // SAFETY: the layout of CGRect (four f64s), as AppKit passes it.
    unsafe impl objc2::Encode for Point {
        const ENCODING: objc2::Encoding = objc2::Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
    }
    unsafe impl objc2::Encode for Size {
        const ENCODING: objc2::Encoding = objc2::Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
    }
    unsafe impl objc2::Encode for Rect {
        const ENCODING: objc2::Encoding = objc2::Encoding::Struct("CGRect", &[Point::ENCODING, Size::ENCODING]);
    }
    use objc2::Encode;

    /// NSVisualEffectMaterialSidebar, NSVisualEffectBlendingModeBehindWindow, NSVisualEffectStateFollowsWindowActiveState.
    const SIDEBAR: isize = 7;
    const BEHIND_WINDOW: isize = 0;
    const FOLLOWS_WINDOW: isize = 0;
    /// NSWindowBelow.
    const BELOW: isize = -1;
    /// NSViewWidthSizable | NSViewHeightSizable.
    const FILL: usize = 2 | 16;

    pub fn sidebar_material(window: &Window, on: bool) {
        let Ok(handle) = raw_window_handle::HasWindowHandle::window_handle(window) else { return };
        let RawWindowHandle::AppKit(handle) = handle.as_raw() else { return };
        let Some(effect) = AnyClass::get(c"NSVisualEffectView") else { return };
        // SAFETY: AppKit calls on the main thread, on the live view GPUI draws into and its window.
        unsafe {
            let view = handle.ns_view.as_ptr().cast::<AnyObject>();
            let ns_window: *mut AnyObject = msg_send![view, window];
            if ns_window.is_null() {
                return;
            }
            let content: *mut AnyObject = msg_send![ns_window, contentView];
            if content.is_null() {
                return;
            }
            // Ours is the effect view that is exactly NSVisualEffectView (GPUI's own blur is a subclass).
            let subviews: *mut AnyObject = msg_send![content, subviews];
            let count: usize = msg_send![subviews, count];
            let mut ours: *mut AnyObject = std::ptr::null_mut();
            for i in 0..count {
                let sub: *mut AnyObject = msg_send![subviews, objectAtIndex: i];
                let class: *const AnyClass = msg_send![sub, class];
                if std::ptr::eq(class, effect) {
                    ours = sub;
                }
            }
            let responder: *mut AnyObject = msg_send![ns_window, firstResponder];
            let name = if responder.is_null() {
                "none".to_string()
            } else {
                let class: *const AnyClass = msg_send![responder, class];
                (*class).name().to_string_lossy().into_owned()
            };
            crate::input_log::log(format!("first responder {name}, content subviews {count}"));
            match (on, ours.is_null()) {
                (true, true) => {
                    let frame: Rect = msg_send![content, bounds];
                    let made: Allocated<AnyObject> = msg_send![effect, alloc];
                    let made: Retained<AnyObject> = msg_send![made, initWithFrame: frame];
                    let _: () = msg_send![&*made, setMaterial: SIDEBAR];
                    let _: () = msg_send![&*made, setBlendingMode: BEHIND_WINDOW];
                    let _: () = msg_send![&*made, setState: FOLLOWS_WINDOW];
                    let _: () = msg_send![&*made, setAutoresizingMask: FILL];
                    let _: () = msg_send![content, addSubview: &*made, positioned: BELOW, relativeTo: std::ptr::null_mut::<AnyObject>()];
                }
                (false, false) => {
                    let _: () = msg_send![ours, removeFromSuperview];
                }
                _ => {}
            }
        }
    }
}
