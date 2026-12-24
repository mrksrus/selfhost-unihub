import UIKit

/// Over the page while the lock or a screen capture hides it: the app switcher's picture, a cold start until the
/// page shows its lock screen, a recording or mirroring of the screen. Its Unlock button comes only when the
/// page has not taken over after a moment (it failed to load).
final class LockCover: UIView {
    private let label = UILabel()
    private let button: UIButton
    private var late = false
    var canUnlock = false { didSet { update() } }
    var capturing = false { didSet { update() } }

    init(background: UIColor?, unlock: @escaping () -> Void) {
        button = UIButton(configuration: .filled(), primaryAction: UIAction(title: String(localized: "Unlock")) { _ in unlock() })
        super.init(frame: .zero)
        backgroundColor = background ?? .systemBackground
        accessibilityViewIsModal = true
        label.accessibilityIdentifier = "lock-cover"
        label.font = .preferredFont(forTextStyle: .title2)
        label.textAlignment = .center
        label.numberOfLines = 0
        let stack = UIStackView(arrangedSubviews: [label, button])
        stack.axis = .vertical
        stack.spacing = 24
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: layoutMarginsGuide.trailingAnchor),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
        update()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            self?.late = true
            self?.update()
        }
    }

    required init?(coder: NSCoder) { nil }

    private func update() {
        label.text = capturing ? String(localized: "UniHub is hidden while the screen is recorded or shown on another screen.") : "UniHub"
        button.isHidden = !(late && canUnlock && !capturing)
    }
}

/// Shows its content inside the secure layer of a secure text field, so a screenshot or recording shows it black
/// while `secure` is on. Public API with undocumented behaviour: a device row owns it on every new iOS.
final class SecureHost: UIView {
    private let field: UITextField
    let content: UIView

    /// Whether this iOS still has that layer; without it the page shows, only not black in a screenshot.
    static var available: Bool { UITextField().subviews.first != nil }

    var secure = false {
        didSet { field.isSecureTextEntry = secure }
    }

    override init(frame: CGRect) {
        let field = UITextField()
        self.field = field
        content = field.subviews.first ?? UIView()
        super.init(frame: frame)
        content.removeFromSuperview()
        content.isUserInteractionEnabled = true
        content.backgroundColor = .clear
        content.frame = bounds
        content.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(content)
    }

    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        content.frame = bounds
    }
}
