import SwiftUI
import UIKit

/// UniHub's colours (src/index.css) for what the app draws itself: the dark palette with the OLED look's greys,
/// which is UniHub's default, and the default light palette.
enum Palette {
    static let page = pair(dark: 0x000000, light: 0xF6F7F9)
    static let text = pair(dark: 0xFFFFFF, light: 0x0F172A)
    static let muted = pair(dark: 0xADADAD, light: 0x5D6470)
    /// A control the person cannot use here.
    static let faint = pair(dark: 0x4D4D4D, light: 0xC9CDD4)
    /// A field, told from the page by its tone.
    static let surface = pair(dark: 0x1F1F1F, light: 0xE9EBEF)
    static let card = pair(dark: 0x141414, light: 0xFFFFFF)
    /// A filled button; its text is white.
    static let accent = UIColor(hex: 0x2563EB)
    /// The accent as text on the page.
    static let accentText = pair(dark: 0x3B82F6, light: 0x2563EB)
    static let ring = pair(dark: 0x60A5FA, light: 0x2563EB)
    static let warning = pair(dark: 0xF59F0A, light: 0xB8610A)
    static let destructive = pair(dark: 0xF87171, light: 0xCA2121)

    /// A calendar's own colour ("#rrggbb"); the accent when it is none.
    static func calendar(_ text: String) -> Color {
        guard text.hasPrefix("#"), text.count == 7, let value = UInt32(text.dropFirst(), radix: 16) else { return accent.color }
        return UIColor(hex: value).color
    }

    private static func pair(dark: UInt32, light: UInt32) -> UIColor {
        UIColor { $0.userInterfaceStyle == .light ? UIColor(hex: light) : UIColor(hex: dark) }
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }

    var color: Color { Color(uiColor: self) }
}
