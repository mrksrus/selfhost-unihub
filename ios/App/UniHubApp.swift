import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        #if DEBUG
        Storage.resetIfAsked()
        #endif
        Storage.excludeFromBackup()
        Storage.noteSettings()
        FileCopies.prune()
        // Before launching ends, so a tap that started the app reaches it.
        UNUserNotificationCenter.current().delegate = LocalNotifications.shared
        // Also when iOS starts the app without a window, for a tick in the ToDo widget.
        TickIntent.run = { task in await WidgetData.tick(task) }
        return true
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var controller: AppController? { window?.rootViewController as? AppController }

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = AppController()
        #if DEBUG
        if let preview = WidgetPreview.controller() { window.rootViewController = preview }
        #endif
        window.makeKeyAndVisible()
        self.window = window
        if let url = connectionOptions.urlContexts.first?.url {
            // Once the first screen is up, so a question can show over it.
            Task { @MainActor [weak self] in self?.controller?.open(url) }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url { controller?.open(url) }
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        controller?.returnedToForeground()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        controller?.resignedActive()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        controller?.becameActive()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        controller?.enteredBackground()
        Storage.excludeFromBackup()
        controller?.left()
    }
}
