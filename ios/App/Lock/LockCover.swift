import UIKit

/// Over the page while the lock or a screen capture hides it: the app switcher's picture, a cold start until the
/// page shows its lock screen, a recording or mirroring of the screen. Its Unlock button comes only when the
/// page has not taken over after a moment (it failed to load).
final class LockCover: UIView {
    private let name = UILabel()
    private let message = UILabel()
    private let button: UIButton
    private let stack = UIStackView()
    private var late = false
    var canUnlock = false { didSet { update() } }
    var capturing = false { didSet { update() } }

    /// `background` and `dark` are the page's own, so the cover is the page's colour in every look.
    init(background: UIColor, dark: Bool, unlock: @escaping () -> Void) {
        var pill = UIButton.Configuration.filled()
        pill.cornerStyle = .capsule
        pill.baseBackgroundColor = Palette.accent
        pill.baseForegroundColor = .white
        pill.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 56, bottom: 14, trailing: 56)
        pill.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = .preferredFont(forTextStyle: .headline)
            return attributes
        }
        button = UIButton(configuration: pill, primaryAction: UIAction(title: String(localized: "Unlock")) { _ in unlock() })
        super.init(frame: .zero)
        overrideUserInterfaceStyle = dark ? .dark : .light
        backgroundColor = background
        accessibilityViewIsModal = true
        // Where the launch screen has it: after a cold start the cover follows it without a jump.
        let mark = UIImageView(image: UIImage(named: "Mark"))
        mark.translatesAutoresizingMaskIntoConstraints = false
        name.accessibilityIdentifier = "lock-cover"
        name.text = "UniHub"
        name.font = UIFontMetrics(forTextStyle: .title2).scaledFont(for: .systemFont(ofSize: 22, weight: .semibold))
        name.adjustsFontForContentSizeCategory = true
        name.textColor = Palette.text
        message.text = String(localized: "UniHub is hidden while the screen is recorded or shown on another screen.")
        message.font = .preferredFont(forTextStyle: .subheadline)
        message.adjustsFontForContentSizeCategory = true
        message.textColor = Palette.muted
        message.textAlignment = .center
        message.numberOfLines = 0
        for part in [name, message, button] as [UIView] { stack.addArrangedSubview(part) }
        stack.axis = .vertical
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(mark)
        addSubview(stack)
        NSLayoutConstraint.activate([
            mark.centerXAnchor.constraint(equalTo: centerXAnchor),
            mark.centerYAnchor.constraint(equalTo: centerYAnchor),
            mark.widthAnchor.constraint(equalToConstant: 72),
            mark.heightAnchor.constraint(equalToConstant: 72),
            stack.topAnchor.constraint(equalTo: mark.bottomAnchor, constant: 16),
            stack.centerXAnchor.constraint(equalTo: centerXAnchor),
            stack.widthAnchor.constraint(lessThanOrEqualToConstant: 290),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: layoutMarginsGuide.trailingAnchor),
        ])
        update()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            self?.late = true
            self?.update()
        }
    }

    required init?(coder: NSCoder) { nil }

    private func update() {
        message.isHidden = !capturing
        button.isHidden = !(late && canUnlock && !capturing)
        stack.setCustomSpacing(capturing ? 10 : 24, after: name)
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
