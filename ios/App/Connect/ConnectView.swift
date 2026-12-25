import SwiftUI

@MainActor
final class ConnectModel: ObservableObject {
    @Published var address: String
    @Published var checking = false
    @Published var error: String?
    /// The server in use when a link asks to switch to another one: it stays until the person connects.
    let current: String?
    var onConnect: (String, Handshake.Result) -> Void = { _, _ in }
    var onStay: (String) -> Void = { _ in }
    var onDeviceCheck: () -> Void = {}
    private var attempt = 0

    init(address: String, current: String?) {
        self.address = address
        self.current = current
    }

    func submit() {
        guard !checking else { return }
        guard let origin = ServerAddress.parse(address) else {
            error = String(localized: "Enter your server's address, such as unihub.example.com. It must use HTTPS.")
            return
        }
        error = nil
        checking = true
        attempt += 1
        let mine = attempt
        Task {
            let result = await Handshake.check(origin)
            guard mine == self.attempt else { return }
            self.checking = false
            switch result {
            case .app, .browser:
                self.onConnect(origin, result)
            case .notUniHub:
                self.error = String(localized: "This address is not a UniHub server.")
            case .unreachable:
                self.error = String(localized: "UniHub could not reach this server. Check the address and the connection. For a server on your local network, allow UniHub under Settings, Privacy & Security, Local Network.")
            case .incompatible:
                self.error = String(localized: "This server needs another version of the UniHub app.")
            case .appTooOld:
                self.error = String(localized: "This server needs a newer UniHub app. Install the newest version, then connect again.")
            }
        }
    }
}

struct ConnectView: View {
    @ObservedObject var model: ConnectModel
    @FocusState private var typing: Bool

    var body: some View {
        GeometryReader { space in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Spacer(minLength: 24)
                    form
                    // The form sits a little above the middle, clear of the keyboard.
                    Spacer(minLength: 24)
                    Spacer(minLength: 0)
                    footer
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 12)
                .frame(maxWidth: 440)
                .frame(maxWidth: .infinity, minHeight: space.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(Palette.page.color.ignoresSafeArea())
    }

    @ViewBuilder
    private var form: some View {
        Image("Mark")
            .resizable()
            .frame(width: 56, height: 56)
            .accessibilityHidden(true)
        Text("Connect to your UniHub server")
            .font(.title.bold())
            .foregroundStyle(Palette.text.color)
            .padding(.top, 24)
        if let current = model.current {
            Text("A link asks UniHub to switch from \(ServerAddress.host(current)) to this server. Nothing changes until you connect.")
                .font(.subheadline)
                .foregroundStyle(Palette.text.color)
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.card.color, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .padding(.top, 20)
        } else {
            Text("Enter the address you open UniHub at in your browser.")
                .font(.subheadline)
                .foregroundStyle(Palette.muted.color)
                .padding(.top, 8)
        }
        TextField("unihub.example.com", text: $model.address)
            .textFieldStyle(.plain)
            .font(.body)
            .foregroundStyle(Palette.text.color)
            .tint(Palette.accentText.color)
            .keyboardType(.URL)
            .textContentType(.URL)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.go)
            .onSubmit { model.submit() }
            .focused($typing)
            .accessibilityIdentifier("server")
            .padding(.horizontal, 16)
            .frame(height: 50)
            .background(Palette.surface.color, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay {
                if typing { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Palette.ring.color, lineWidth: 1.5) }
            }
            .padding(.top, 24)
        if let error = model.error {
            Text(error)
                .font(.subheadline)
                .foregroundStyle(Palette.destructive.color)
                .padding(.top, 10)
                .accessibilityIdentifier("connectError")
        }
        Button {
            model.submit()
        } label: {
            model.checking ? Text("Checking…") : Text("Connect")
        }
        .buttonStyle(PillButtonStyle())
        .disabled(model.checking)
        .padding(.top, 16)
        .accessibilityIdentifier("connect")
        if let current = model.current {
            Button("Stay with \(ServerAddress.host(current))") { model.onStay(current) }
                .buttonStyle(TextButtonStyle())
                .padding(.top, 6)
                .accessibilityIdentifier("stay")
        }
    }

    private var footer: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(BuildInfo.summary)
                .font(.caption)
                .foregroundStyle(Palette.muted.color)
                .accessibilityIdentifier("version")
            Spacer()
            #if DEVICE_CHECK
            Button("Device check") { model.onDeviceCheck() }
                .font(.footnote)
                .foregroundStyle(Palette.accentText.color)
                .frame(minHeight: 44)
                .accessibilityIdentifier("deviceCheck")
            #endif
        }
    }
}
