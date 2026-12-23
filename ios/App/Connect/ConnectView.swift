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

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Connect to your UniHub server")
                .font(.title2.bold())
            if let current = model.current {
                Text("A link asks UniHub to switch from \(ServerAddress.host(current)) to this server. Nothing changes until you connect.")
            }
            TextField("unihub.example.com", text: $model.address)
                .textFieldStyle(.roundedBorder)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .onSubmit { model.submit() }
                .accessibilityIdentifier("server")
            if let error = model.error {
                Text(error)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("connectError")
            }
            Button {
                model.submit()
            } label: {
                (model.checking ? Text("Checking…") : Text("Connect"))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(model.checking)
            .accessibilityIdentifier("connect")
            if let current = model.current {
                Button("Stay with \(ServerAddress.host(current))") { model.onStay(current) }
                    .accessibilityIdentifier("stay")
            }
            #if DEVICE_CHECK
            Button("Device check") { model.onDeviceCheck() }
                .accessibilityIdentifier("deviceCheck")
            #endif
            Spacer()
            Text(BuildInfo.summary)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .accessibilityIdentifier("version")
        }
        .padding(24)
    }
}
