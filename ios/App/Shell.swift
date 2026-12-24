import SwiftUI

/// The screens the app draws itself (connect, error) follow UniHub's accepted look: its page, text and accent
/// colours, pills for buttons, tone instead of lines.

/// The one main action of a screen: a filled pill.
struct PillButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Palette.accent.color, in: Capsule())
            .opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.55)
    }
}

/// Another way out, as plain accent text with a full touch target.
struct TextButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body)
            .foregroundStyle(Palette.accentText.color)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

/// Hosts a screen shown before any page: dark, UniHub's default, whatever the iPhone's appearance.
final class ShellHost<Content: View>: UIHostingController<Content> {
    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
}

/// Over the page area when the server does not answer.
struct ErrorView: View {
    let host: String
    let background: Color
    let again: () -> Void
    let change: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            Text("UniHub cannot reach \(host).")
                .font(.title3.weight(.semibold))
                .foregroundStyle(Palette.text.color)
            Text("Check your connection. If the server has moved, change its address.")
                .font(.subheadline)
                .foregroundStyle(Palette.muted.color)
                .padding(.top, 8)
            Button("Try again", action: again)
                .buttonStyle(PillButtonStyle())
                .padding(.top, 28)
            Button("Change server", action: change)
                .buttonStyle(TextButtonStyle())
                .padding(.top, 6)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: 300)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(background.ignoresSafeArea())
    }
}
