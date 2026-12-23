import SwiftUI
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: VersionView())
        window.makeKeyAndVisible()
        self.window = window
    }
}

struct VersionView: View {
    var body: some View {
        VStack(spacing: 8) {
            Text("UniHub")
                .font(.largeTitle.bold())
            Text(BuildInfo.summary)
                .accessibilityIdentifier("version")
        }
        .padding()
    }
}
