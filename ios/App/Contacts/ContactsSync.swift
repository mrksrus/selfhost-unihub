import Contacts
import CryptoKit
import Foundation

/// The app's own requests (AppSession), or a test's stand-in.
@MainActor
protocol ContactsServer: AnyObject {
    func request(_ method: String, _ path: String, body: Data?, type: String) async throws -> AppSession.Answer
}

extension AppSession: ContactsServer {}

/// Keeps the signed-in person's UniHub contacts in the iPhone's own contacts, in a group "UniHub" of the account
/// that was the default when it was turned on, both ways:
///
/// - UniHub → phone: new, changed and deleted contacts, the shared books the person keeps on their phones included
///   (docs/ANDROID.md has the fields; notes never reach the phone; ContactMerge has the rules).
/// - Phone → UniHub: an edit of a card UniHub wrote, and a new card put into the group (it goes to the person's own
///   contacts). A card of a book the person may not edit is put back as UniHub has it; what they added to it stays in a
///   card of their own.
/// - Never phone → UniHub: a deletion. No request here deletes anything in UniHub; a card deleted on the phone comes
///   back at the next sync, and so does a picture removed there.
///
/// It runs when the app opens and when it is left, and stops without changing anything when access is not full,
/// the group or its account is gone, or a listing fails. Only cards with this server's and person's marker
/// (ContactPhone) are ever changed or removed. Signing out, another person, and phone contacts forbidden by a policy
/// (the listing answers MODULE_DISABLED) remove UniHub's cards from the phone, never from UniHub.
@MainActor
final class ContactsSync {
    enum Problem: String {
        case signedOut, unsupported, denied, limited, noGroups, accountGone, groupGone, forbidden, failed

        var message: String {
            switch self {
            case .signedOut: String(localized: "Sign in to UniHub first.")
            case .unsupported: String(localized: "This server does not offer contacts for the iPhone app.")
            case .denied: String(localized: "UniHub may not use contacts on this iPhone. Allow it in Settings, Apps, UniHub, Contacts.")
            case .limited: String(localized: "UniHub can see only some of your contacts, so it does not sync them. Allow full access in Settings, Apps, UniHub, Contacts.")
            case .noGroups: String(localized: "The default contacts account on this iPhone has no groups, so UniHub cannot keep its contacts there. Choose another default account in Settings, Apps, Contacts, then try again.")
            case .accountGone: String(localized: "The contacts account UniHub used is no longer on this iPhone. Turn contacts off and on again to use the current default account.")
            case .groupGone: String(localized: "The UniHub group is gone from this iPhone's contacts. Turn contacts off and on again to make it again.")
            case .forbidden: String(localized: "Contacts on phones are turned off for you on this server. UniHub's contacts were removed from this iPhone; they stay in UniHub.")
            case .failed: String(localized: "The last sync did not finish. It runs again when you open or leave UniHub.")
            }
        }
    }

    static let groupName = "UniHub"
    private static let page = 2000
    private static let maxContacts = 100_000
    private static let photosPerSync = 200
    // Refusals that say nothing about the contact: the sync stops instead of skipping it.
    private static let postponing: Set<String> = ["MODULE_DISABLED", "RESTORE_IN_PROGRESS", "APP_LOCK_REQUIRED"]

    let origin: String
    private let server: ContactsServer
    private let scope: SessionScope
    private let store: CNContactStore
    private let file: URL
    private let access: () -> CNAuthorizationStatus
    private var saved: Saved
    private var person: String?
    private var problem: Problem?
    private var running: Task<Problem?, Never>?

    init(origin: String, server: ContactsServer, scope: SessionScope, store: CNContactStore = CNContactStore(),
         file: URL = ContactsSync.defaultFile, access: @escaping () -> CNAuthorizationStatus = { CNContactStore.authorizationStatus(for: .contacts) }) {
        self.origin = origin
        self.server = server
        self.scope = scope
        self.store = store
        self.file = file
        self.access = access
        saved = Self.load(file)
    }

    nonisolated static var defaultFile: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("contacts.json")
    }

    /// Whose contacts and which person: a hash of the server and the person's id, the marker's scope.
    nonisolated static func scope(origin: String, person: String) -> String {
        SHA256.hash(data: Data((origin + "\n" + person).utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: The page's `contacts` message

    /// `status`, `enable`, `disable` or `remove`: answers `{ ok, state, error }` as Android's `notifications` does.
    func answer(_ action: String) async -> [String: Any] {
        if let running { _ = await running.value }
        saved = Self.load(file)
        var failure: Problem?
        switch action {
        case "status": _ = try? await who()
        case "enable": failure = await enable()
        case "disable": failure = await turnOff(remove: false)
        case "remove": failure = await turnOff(remove: true)
        default: return ["ok": false, "error": String(localized: "UniHub did not understand the page. Update UniHub.")]
        }
        var answer: [String: Any] = ["ok": failure == nil, "state": state()]
        if let failure { answer["error"] = failure.message }
        return answer
    }

    private func state() -> [String: Any] {
        let mine = person.flatMap { saved.people[$0] }
        let access: String = switch self.access() {
        case .authorized: "full"
        case .limited: "limited"
        case .notDetermined: "undecided"
        default: "denied"
        }
        return ["enabled": mine?.on ?? false, "access": access, "count": mine?.links.count ?? 0,
                "lastSync": mine?.lastSync.map { ISO8601DateFormatter().string(from: $0) } ?? NSNull(),
                "problem": problem?.rawValue ?? NSNull(), "message": problem?.message ?? NSNull()]
    }

    private func enable() async -> Problem? {
        do {
            guard let me = try await who() else { return .signedOut }
            guard try await supported() else { return .unsupported }
            if access() == .notDetermined { _ = try? await store.requestAccess(for: .contacts) }
            if let refused = accessProblem() { return refused }
            let container = store.defaultContainerIdentifier()
            guard let account = try store.containers(matching: CNContainer.predicateForContainers(withIdentifiers: [container])).first,
                  account.type != .exchange else { return .noGroups }
            let group: String
            if let existing = try store.groups(matching: CNGroup.predicateForGroupsInContainer(withIdentifier: container)).first(where: { $0.name == Self.groupName }) {
                group = existing.identifier
            } else {
                let made = CNMutableGroup()
                made.name = Self.groupName
                let request = CNSaveRequest()
                request.add(made, toContainerWithIdentifier: container)
                do { try store.execute(request) } catch { return .noGroups }
                group = made.identifier
            }
            var mine = saved.people[me] ?? Person()
            // Another account: what was synced to the old one says nothing about this one.
            if mine.container != container { (mine.links, mine.pending) = ([:], [:]) }
            (mine.on, mine.container, mine.group) = (true, container, group)
            saved.people[me] = mine
            write()
            problem = nil
            await sync()
            return problem
        } catch AppSession.Failure.stale {
            return .signedOut
        } catch {
            return .failed
        }
    }

    /// Off leaves the phone's copies; `remove` also deletes them from the phone (never from UniHub).
    private func turnOff(remove: Bool) async -> Problem? {
        guard let me = try? await who() else { return .signedOut }
        // A sync that began meanwhile (UniHub opened or left) holds the old answer: it ends first.
        while let running { _ = await running.value; await Task.yield() }
        saved.people[me]?.on = false
        write()
        problem = nil
        guard remove else { return nil }
        if let refused = accessProblem() { return refused }
        do { try removeFromPhone(me) } catch { return .failed }
        return nil
    }

    // MARK: Sync

    /// One sync; a second request while one runs waits for it.
    func sync() async {
        if let running {
            problem = await running.value
            return
        }
        saved = Self.load(file)
        let task = Task { await run() }
        running = task
        problem = await task.value
        running = nil
    }

    private func run() async -> Problem? {
        let token = scope.current
        // Nothing is asked or changed without full access: a limited view of the phone's cards is not a listing.
        if let refused = accessProblem() { return refused }
        do {
            guard let me = try await who() else { return .signedOut }
            // After a reinstall nothing says whose cards are on the phone: a sign-out must still find them.
            if saved.onPhone == nil, try !markedCards(scope: me, container: nil).isEmpty { saved.onPhone = me; write() }
            // Another person's cards leave the phone before this one's come, and also when this one wants none.
            if let other = saved.onPhone, other != me { try removeFromPhone(other) }
            guard let mine = saved.people[me], mine.on else { return nil }
            guard try await supported() else { return .unsupported }
            guard try !store.containers(matching: CNContainer.predicateForContainers(withIdentifiers: [mine.container])).isEmpty else { return .accountGone }
            guard try store.groups(matching: CNGroup.predicateForGroups(withIdentifiers: [mine.group])).contains(where: { $0.identifier == mine.group }) else { return .groupGone }
            guard let remote = try await listing() else {
                guard scope.isCurrent(token) else { return nil }
                try removeFromPhone(me)
                return .forbidden
            }
            guard scope.isCurrent(token) else { return nil }
            var pass = Pass(scope: me, person: mine, remote: remote, token: token)
            // What is done stays done when the sync stops midway: an unsaved card would read as a deletion next time.
            defer { keep(pass) }
            try await reconcile(&pass)
            keep(pass)
            try await photos(&pass)
            pass.person.lastSync = Date()
            return nil
        } catch AppSession.Failure.stale {
            return nil
        } catch {
            return .failed
        }
    }

    private func accessProblem() -> Problem? {
        switch access() {
        case .authorized: nil
        case .limited: .limited
        default: .denied
        }
    }

    /// The person signed in now; nil when signed out.
    private func who() async throws -> String? {
        let answer = try await server.request("GET", "/api/auth/me?background=1", body: nil, type: "")
        guard answer.status == 200 else {
            if answer.status == 401 { person = nil; return nil }
            throw Unexpected()
        }
        let user = (try JSONSerialization.jsonObject(with: answer.body) as? [String: Any])?["user"] as? [String: Any]
        let id = ContactCard.text(user?["id"])
        guard !id.isEmpty else { throw Unexpected() }
        person = Self.scope(origin: origin, person: id)
        return person
    }

    private func supported() async throws -> Bool {
        let answer = try await server.request("GET", "/api/version", body: nil, type: "")
        guard answer.status == 200 else { throw Unexpected() }
        let features = (try JSONSerialization.jsonObject(with: answer.body) as? [String: Any])?["features"] as? [String] ?? []
        return features.contains("contacts-vcard") && features.contains("contacts-books")
    }

    // MARK: The server's contacts

    /// A contact in UniHub, keyed as its marker names it: "<id>" for the person's own, "<book>/<id>" for a book's.
    struct Remote {
        let key: String
        /// Its route, e.g. /api/contacts/<id>.
        let path: String
        let collection: String
        let book: String?
        let editable: Bool
        let json: [String: Any]
        let card: ContactCard
        var version: Int? { json["version"] as? Int }
        var photo: String { ((json["photo"] as? [String: Any])?["etag"] as? String) ?? "" }

        init?(json: [String: Any], collection: String, book: String?, editable: Bool) {
            let id = ContactCard.text(json["id"])
            guard !id.isEmpty else { return nil }
            key = book.map { $0 + "/" + id } ?? id
            path = collection + ContactsSync.encode(id)
            (self.collection, self.book, self.editable) = (collection, book, editable)
            self.json = json
            card = ContactCard(json: json)
        }

        func with(_ json: [String: Any]) -> Remote? { Remote(json: json, collection: collection, book: book, editable: editable) }
    }

    private struct Unexpected: Error {}

    nonisolated static func encode(_ id: String) -> String {
        id.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_."))) ?? id
    }

    private func json(_ answer: AppSession.Answer) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: answer.body)) as? [String: Any]
    }

    private func refused(_ answer: AppSession.Answer) -> Bool {
        answer.status == 403 && json(answer)?["code"] as? String == "MODULE_DISABLED"
    }

    /// Every contact of the person and of their books on phones; nil while UniHub refuses phone contacts.
    /// A listing that fails or comes back partial throws: nothing may be decided by it.
    private func listing() async throws -> [String: Remote]? {
        var remote: [String: Remote] = [:]
        guard let own = try await pages("/api/contacts", collection: "/api/contacts/", book: nil, editable: true) else { return nil }
        own.forEach { remote[$0.key] = $0 }
        let phone = try await server.request("GET", "/api/address-books/phone", body: nil, type: "")
        if refused(phone) { return remote }
        guard phone.status == 200, let books = json(phone)?["books"] as? [[String: Any]] else { throw Unexpected() }
        let all = try await server.request("GET", "/api/address-books", body: nil, type: "")
        guard all.status == 200, let permissions = json(all)?["books"] as? [[String: Any]] else { throw Unexpected() }
        for book in books {
            let id = ContactCard.text(book["id"])
            let permission = permissions.first { ContactCard.text($0["id"]) == id }?["permission"] as? String
            let base = "/api/address-books/" + Self.encode(id) + "/contacts"
            // A book gone between the two requests is left out; its cards leave the phone.
            guard !id.isEmpty, let contacts = try await pages(base, collection: base + "/", book: id, editable: permission == "edit" || permission == "manage") else { continue }
            contacts.forEach { remote[$0.key] = $0 }
        }
        return remote
    }

    private func pages(_ route: String, collection: String, book: String?, editable: Bool) async throws -> [Remote]? {
        var contacts: [Remote] = []
        var offset = 0
        while true {
            let answer = try await server.request("GET", "\(route)?limit=\(Self.page)&offset=\(offset)", body: nil, type: "")
            if refused(answer) || (book != nil && answer.status == 404) { return nil }
            guard answer.status == 200, let page = json(answer), let rows = page["contacts"] as? [[String: Any]],
                  let more = page["has_more"] as? Bool else { throw Unexpected() }
            contacts += rows.compactMap { Remote(json: $0, collection: collection, book: book, editable: editable) }
            if !more { return contacts }
            guard !rows.isEmpty else { throw Unexpected() }
            offset += rows.count
            guard offset < Self.maxContacts else { throw Unexpected() }
        }
    }

    /// Saves a contact: a new one into the person's own contacts, or a change with the version it was merged with and
    /// UniHub's notes and categories as they are. Nil when UniHub refused this one contact (a conflict merges next time).
    private func save(_ card: ContactCard, over existing: Remote?) async throws -> Remote? {
        var body = card.forServer().json(ids: existing != nil)
        if let existing {
            guard let version = existing.version else { return nil }
            body["notes"] = existing.json["notes"] ?? NSNull()
            body["categories"] = existing.json["categories"] ?? [String]()
            body["version"] = version
        }
        let answer = try await server.request(existing == nil ? "POST" : "PUT", existing?.path ?? "/api/contacts",
                                              body: try JSONSerialization.data(withJSONObject: body), type: "application/json")
        guard let contact = try contact(of: answer) else { return nil }
        return existing.map { $0.with(contact) } ?? Remote(json: contact, collection: "/api/contacts/", book: nil, editable: true)
    }

    private func contact(of answer: AppSession.Answer) throws -> [String: Any]? {
        switch answer.status {
        case 200: return json(answer)?["contact"] as? [String: Any]
        case 400...499 where !Self.postponing.contains(json(answer)?["code"] as? String ?? ""): return nil
        default: throw Unexpected()
        }
    }

    // MARK: Both sides together

    private struct Pass {
        let scope: String
        var person: Person
        var remote: [String: Remote]
        let token: SessionScope.Token
        /// The phone card of each key after this sync.
        var cards: [String: String] = [:]
    }

    private struct PhoneCards {
        var marked: [String: [CNContact]] = [:]
        /// Cards in the UniHub group without any UniHub marker: new on the phone.
        var new: [CNContact] = []
    }

    private func readPhone(_ pass: Pass) throws -> PhoneCards {
        var cards = PhoneCards()
        // shortcut: reads and writes the address book on the main thread; move off it if large books make the app stutter.
        let ids = try markedCards(scope: pass.scope, container: pass.person.container).map(\.identifier)
        if !ids.isEmpty {
            let request = CNContactFetchRequest(keysToFetch: ContactPhone.fetchKeys)
            request.predicate = CNContact.predicateForContacts(withIdentifiers: ids)
            request.unifyResults = false
            try store.enumerateContacts(with: request) { contact, _ in
                for key in ContactPhone.keys(contact, scope: pass.scope) { cards.marked[key, default: []].append(contact) }
            }
        }
        let members = CNContactFetchRequest(keysToFetch: ContactPhone.fetchKeys)
        members.predicate = CNContact.predicateForContactsInGroup(withIdentifier: pass.person.group)
        members.unifyResults = false
        try store.enumerateContacts(with: members) { contact, _ in
            if !ContactPhone.isMarked(contact) { cards.new.append(contact) }
        }
        return cards
    }

    private func markedCards(scope: String, container: String?) throws -> [CNContact] {
        try Self.markedCards(scope: scope, container: container, store: store)
    }

    /// The cards of one scope in a container, or in every account (nil), raw (a card the phone links to another one is still its own).
    private static func markedCards(scope: String, container: String?, store: CNContactStore) throws -> [CNContact] {
        let request = CNContactFetchRequest(keysToFetch: [CNContactIdentifierKey, CNContactUrlAddressesKey] as [CNKeyDescriptor])
        request.predicate = container.map { CNContact.predicateForContactsInContainer(withIdentifier: $0) }
        request.unifyResults = false
        var found: [CNContact] = []
        try store.enumerateContacts(with: request) { contact, _ in
            if !ContactPhone.keys(contact, scope: scope).isEmpty { found.append(contact) }
        }
        return found
    }

    private func reconcile(_ pass: inout Pass) async throws {
        let phone = try readPhone(pass)
        // Recorded before the first write: a sign-out must find every card this sync makes.
        saved.onPhone = pass.scope
        saved.sessionEnded = nil
        write()

        // Cards UniHub wrote: merged, or gone from the phone when gone from UniHub.
        for (key, cards) in phone.marked {
            // Two cards of one contact (written by two iPhones at once, say): one stays.
            for extra in cards.dropFirst() { try takeOff(extra, pass) }
            if cards.count > 1 { pass.person.links[key] = nil }
            guard let remote = pass.remote[key] else {
                try takeOff(cards[0], pass)
                pass.person.links[key] = nil
                continue
            }
            // The kept one may be the older card: its missing values are no deletions.
            try await merge(cards[0], remote, base: cards.count > 1 ? nil : pass.person.links[key], pass: &pass)
        }

        // New cards in the group go to the person's own contacts. One whose creation was answered by nothing is found
        // again among the contacts no card stands for, by what it was sent with and its name (a shared number is not enough).
        var pending: [String: [String]] = [:]
        for contact in phone.new {
            let sent = ContactPhone.card(contact).forServer()
            guard sent.hasIdentity else { continue }
            if let keys = pass.person.pending[contact.identifier], let remote = pass.remote.values.first(where: { remote in
                !remote.key.contains("/") && pass.cards[remote.key] == nil && remote.card.name.forPhone() == sent.name.forPhone()
                    && remote.card.organization == sent.organization && !Set(remote.card.identity()).isDisjoint(with: keys)
            }) {
                try await merge(contact, remote, base: nil, pass: &pass, mark: true)
                continue
            }
            pass.person.pending[contact.identifier] = sent.identity()
            keep(pass)
            guard let created = try await save(sent, over: nil) else { continue }
            pass.remote[created.key] = created
            // Read again: an edit made while UniHub answered stays, and goes up next time. Deleted meanwhile: it comes back below.
            guard let now = try current(contact.identifier) else { continue }
            let marked = now.mutableCopy() as! CNMutableContact
            ContactPhone.mark(marked, ContactPhone.marker(scope: pass.scope, key: created.key))
            try execute(pass) { $0.update(marked) }
            // Cleared only once the marker is on the card, so a failed write is found again, not created twice.
            pass.person.pending[contact.identifier] = nil
            pass.cards[created.key] = contact.identifier
            pass.person.links[created.key] = ContactLink(phone: ContactPhone.card(contact).forPhone(), server: created.card.withoutIds(), serverPhoto: created.photo)
            keep(pass)
        }
        for (id, keys) in pass.person.pending where phone.new.contains(where: { $0.identifier == id }) { pending[id] = keys }
        pass.person.pending = pending

        // New in UniHub, and those deleted on the phone: they come back.
        let unihubGroup = try group(pass.person.group)
        for remote in pass.remote.values where pass.cards[remote.key] == nil {
            let card = remote.card.forPhone()
            guard card.hasIdentity else { continue }
            let contact = CNMutableContact()
            ContactPhone.write(card, marker: ContactPhone.marker(scope: pass.scope, key: remote.key), to: contact)
            try execute(pass) {
                $0.add(contact, toContainerWithIdentifier: pass.person.container)
                $0.addMember(contact, to: unihubGroup)
            }
            pass.cards[remote.key] = contact.identifier
            pass.person.links[remote.key] = ContactLink(phone: card, server: remote.card.withoutIds())
        }
        pass.person.links = pass.person.links.filter { pass.cards[$0.key] != nil }
    }

    /// One card with its contact: merged both ways when the person may edit it, else put back as UniHub has it. A card
    /// they may not edit that holds something of their own (`release`) becomes theirs, and UniHub's comes anew.
    /// Its link is updated once both sides hold the result; a refusal or an edit meanwhile leaves it for next time.
    private func merge(_ contact: CNContact, _ remote: Remote, base: ContactLink?, pass: inout Pass, mark: Bool = false) async throws {
        pass.cards[remote.key] = contact.identifier
        let phone = ContactPhone.card(contact)
        // Edited on the phone since it was read: not overwritten, merged next time.
        func unchanged() throws -> Bool { try current(contact.identifier).map { ContactCard.same(ContactPhone.card($0), phone) } == true }
        if !remote.editable {
            // UniHub's contact as it is now counts as written too. Whose picture it is stays open without a last sync, and
            // while UniHub has one: another iPhone on the same iCloud account may have written it.
            let links = ContactPhone.keys(contact, scope: pass.scope).compactMap { pass.person.links[$0] }
            let now = ContactLink(phone: remote.card.forPhone(), server: remote.card, photoComing: links.isEmpty || !remote.photo.isEmpty ? true : nil)
            if ContactPhone.holdsOwn(contact, links + [now]) {
                guard try unchanged() else { return }
                if links.isEmpty { pass.person.links[remote.key] = now }
                try takeOff(contact, pass)
                (pass.cards[remote.key], pass.person.links[remote.key]) = (nil, nil)
                return
            }
        }
        var merged = remote.editable
            ? ContactMerge.merge(phone: phone, phoneBase: base?.phone ?? ContactCard(), server: remote.card, serverBase: base?.server ?? ContactCard())
            : MergedContact(phone: remote.card.forPhone(), server: remote.card)
        // A card cleared on the phone never empties the contact in UniHub: UniHub's copy goes back instead.
        if !merged.server.forServer().hasIdentity && remote.card.hasIdentity { merged = MergedContact(phone: remote.card.forPhone(), server: remote.card) }
        let writesPhone = mark || !ContactCard.same(merged.phone, phone)
        let writesServer = remote.editable && !ContactCard.same(merged.server, remote.card)
        if writesPhone || writesServer, try !unchanged() { return }
        if writesPhone {
            let changed = contact.mutableCopy() as! CNMutableContact
            ContactPhone.write(merged.phone, marker: ContactPhone.marker(scope: pass.scope, key: remote.key), to: changed)
            try execute(pass) { $0.update(changed) }
        }
        var now = remote
        if writesServer {
            // Cards already written stay known if the app ends during this request.
            keep(pass)
            // Refused (changed in UniHub meanwhile, say): merged again next time.
            guard let written = try await save(merged.server, over: remote) else { return }
            now = written
            pass.remote[remote.key] = written
        }
        pass.person.links[remote.key] = ContactLink(phone: merged.phone, server: now.card.withoutIds(), phonePhoto: base?.phonePhoto ?? "", serverPhoto: base?.serverPhoto ?? "",
                                                     photoComing: base?.photoComing)
        if writesServer { keep(pass) }
    }

    /// The card as the phone holds it now; nil once deleted.
    private func current(_ id: String) throws -> CNContact? {
        let request = CNContactFetchRequest(keysToFetch: ContactPhone.fetchKeys)
        request.predicate = CNContact.predicateForContacts(withIdentifiers: [id])
        request.unifyResults = false
        var found: CNContact?
        try store.enumerateContacts(with: request) { contact, _ in found = contact }
        return found
    }

    /// Saves what this sync has done so far, unless its session ended: the removal at that end owns the saved state.
    private func keep(_ pass: Pass) {
        guard scope.isCurrent(pass.token) else { return }
        saved.people[pass.scope] = pass.person
        write()
    }

    // MARK: Photos

    enum PhotoStep: Equatable { case none, download, upload }

    /// A picture changed on one side since the last sync goes to the other, UniHub's when both changed. A picture
    /// removed on the phone, or changed on a card the person may not edit, is put back from UniHub.
    nonisolated static func photoStep(phone: String, phoneBase: String, server: String, serverBase: String, editable: Bool) -> PhotoStep {
        if server != serverBase { return .download }
        if phone == phoneBase { return .none }
        return editable && !phone.isEmpty ? .upload : .download
    }

    private func photos(_ pass: inout Pass) async throws {
        var budget = Self.photosPerSync
        let ids = Array(pass.cards.values)
        guard !ids.isEmpty else { return }
        var held: [String: String] = [:]
        try photoCards(ids) { held[$0.identifier] = ContactPhone.photoIdentity($0.imageData) }
        // Known before the first one is on its card, which would else look like the person's own picture.
        for key in pass.cards.keys where pass.person.links[key]?.phonePhoto == "" && pass.remote[key]?.photo.isEmpty == false {
            pass.person.links[key]?.photoComing = true
        }
        keep(pass)
        for (key, id) in pass.cards {
            guard var link = pass.person.links[key], let remote = pass.remote[key] else { continue }
            let phone = held[id] ?? ""
            let step = Self.photoStep(phone: phone, phoneBase: link.phonePhoto, server: remote.photo, serverBase: link.serverPhoto, editable: remote.editable)
            guard step != .none, budget > 0 else { continue }
            budget -= 1
            if step == .download {
                var picture: Data?
                if !remote.photo.isEmpty {
                    let answer = try await server.request("GET", remote.path + "/photo?size=full", body: nil, type: "")
                    guard answer.status == 200 || (400...499).contains(answer.status) else { throw Unexpected() }
                    guard answer.status == 200, !answer.body.isEmpty else { continue }
                    picture = answer.body
                }
                var written = ""
                try photoCards([id]) { contact in
                    let changed = contact.mutableCopy() as! CNMutableContact
                    changed.imageData = picture
                    try execute(pass) { $0.update(changed) }
                }
                // As the phone holds it now, so the phone's own scaling is no change.
                try photoCards([id]) { written = ContactPhone.photoIdentity($0.imageData) }
                (link.phonePhoto, link.serverPhoto) = (written, remote.photo)
            } else {
                var picture = Data()
                try photoCards([id]) { picture = $0.imageData ?? Data() }
                let answer = try await server.request("PUT", remote.path + "/photo?source=ios", body: picture, type: "application/octet-stream")
                // A picture UniHub cannot take stays on the phone; it is offered again when it changes.
                let contact = try contact(of: answer)
                link.phonePhoto = phone
                if let contact, let now = remote.with(contact) {
                    link.serverPhoto = now.photo
                    pass.remote[key] = now
                }
            }
            link.photoComing = nil
            pass.person.links[key] = link
            // A picture sent is kept at once; one fetched and lost is only fetched again.
            if step == .upload { keep(pass) }
        }
    }

    private func photoCards(_ ids: [String], _ each: (CNContact) throws -> Void) throws {
        let request = CNContactFetchRequest(keysToFetch: [CNContactIdentifierKey, CNContactImageDataKey] as [CNKeyDescriptor])
        request.predicate = CNContact.predicateForContacts(withIdentifiers: ids)
        request.unifyResults = false
        var failure: Error?
        try store.enumerateContacts(with: request) { contact, stop in
            do { try each(contact) } catch { failure = error; stop.pointee = true }
        }
        if let failure { throw failure }
    }

    // MARK: Writing to the phone

    /// A write for a session that ended since the sync began is dropped, and the sync with it.
    private func execute(_ pass: Pass, _ build: (CNSaveRequest) throws -> Void) throws {
        guard scope.isCurrent(pass.token) else { throw AppSession.Failure.stale }
        let request = CNSaveRequest()
        try build(request)
        try store.execute(request)
    }

    /// One of this sync's cards goes from the phone.
    private func takeOff(_ contact: CNContact, _ pass: Pass) throws {
        guard scope.isCurrent(pass.token) else { throw AppSession.Failure.stale }
        try store.execute(Self.release([contact], pass.scope, pass.person.links, store: store))
    }

    /// Deletes UniHub's cards. One that also holds something UniHub did not write stays: without the marker and
    /// outside the group it is the person's own, and nothing sends it to UniHub.
    private static func release(_ cards: [CNContact], _ who: String, _ links: [String: ContactLink], store: CNContactStore) throws -> CNSaveRequest {
        let request = CNSaveRequest()
        var kept = Set<String>()
        for contact in cards {
            let card = contact.mutableCopy() as! CNMutableContact
            if ContactPhone.holdsOwn(contact, ContactPhone.keys(contact, scope: who).compactMap { links[$0] }) {
                ContactPhone.unmark(card)
                request.update(card)
                kept.insert(contact.identifier)
            } else {
                request.delete(card)
            }
        }
        guard !kept.isEmpty else { return request }
        for group in try store.groups(matching: nil) where group.name == groupName {
            let members = CNContactFetchRequest(keysToFetch: [CNContactIdentifierKey as CNKeyDescriptor])
            members.predicate = CNContact.predicateForContactsInGroup(withIdentifier: group.identifier)
            members.unifyResults = false
            try store.enumerateContacts(with: members) { contact, _ in
                if kept.contains(contact.identifier) { request.removeMember(contact, from: group) }
            }
        }
        return request
    }

    private func group(_ id: String) throws -> CNGroup {
        guard let group = try store.groups(matching: CNGroup.predicateForGroups(withIdentifiers: [id])).first else { throw Unexpected() }
        return group
    }

    private func removeFromPhone(_ who: String) throws {
        guard accessProblem() == nil else { return }
        try Self.remove(who, from: &saved, store: store)
        write()
    }

    /// Takes one person's UniHub cards off the phone (`release`), in every account (a former default's too, and after a
    /// reinstall), never anything in UniHub. Throws while any is left.
    private static func remove(_ who: String, from saved: inout Saved, store: CNContactStore) throws {
        let ids = try markedCards(scope: who, container: nil, store: store).map(\.identifier)
        if !ids.isEmpty {
            let request = CNContactFetchRequest(keysToFetch: ContactPhone.fetchKeys)
            request.predicate = CNContact.predicateForContacts(withIdentifiers: ids)
            request.unifyResults = false
            var cards: [CNContact] = []
            try store.enumerateContacts(with: request) { contact, _ in cards.append(contact) }
            try store.execute(release(cards, who, saved.people[who]?.links ?? [:], store: store))
            guard try markedCards(scope: who, container: nil, store: store).isEmpty else { throw Unexpected() }
        }
        saved.people[who]?.links = [:]
        saved.people[who]?.pending = [:]
        if saved.onPhone == who { (saved.onPhone, saved.sessionEnded) = (nil, nil) }
    }

    /// Signing out, another server, a revoked session: the end of a session takes UniHub's cards off the phone.
    /// Needs no server, and works before any sync object exists (a change of server at start).
    static func sessionEnded(store: CNContactStore = CNContactStore(), file: URL = defaultFile,
                             access: CNAuthorizationStatus = CNContactStore.authorizationStatus(for: .contacts)) {
        var saved = load(file)
        guard let who = saved.onPhone else { return }
        // Without full access they stay for now: `removeLeftBehind`.
        saved.sessionEnded = true
        if access == .authorized { try? remove(who, from: &saved, store: store) }
        write(saved, to: file)
    }

    /// At every start: cards of an ended session that could not be removed then. iOS starts the app anew when its access changes.
    static func removeLeftBehind(store: CNContactStore = CNContactStore(), file: URL = defaultFile,
                                 access: CNAuthorizationStatus = CNContactStore.authorizationStatus(for: .contacts)) {
        if load(file).sessionEnded == true { sessionEnded(store: store, file: file, access: access) }
    }

    // MARK: Saved state

    struct ContactLink: Codable {
        /// Each side's card after the last sync, and its picture: the phone's hash, UniHub's etag.
        var phone: ContactCard
        var server: ContactCard
        var phonePhoto = ""
        var serverPhoto = ""
        /// UniHub's picture is on its way to a card that had none.
        var photoComing: Bool?
    }

    struct Person: Codable {
        var on = false
        var container = ""
        var group = ""
        var links: [String: ContactLink] = [:]
        /// New cards sent to UniHub without an answer yet: the card's id → what it was sent with (ContactCard.identity).
        var pending: [String: [String]] = [:]
        var lastSync: Date?
    }

    struct Saved: Codable {
        /// By scope (a server and a person).
        var people: [String: Person] = [:]
        /// Whose cards are on the phone now.
        var onPhone: String?
        /// Their session is over and the cards are still to be removed.
        var sessionEnded: Bool?
    }

    private func write() { Self.write(saved, to: file) }

    private static func write(_ saved: Saved, to file: URL) {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(saved).write(to: file, options: [.atomic])
    }

    private static func load(_ file: URL) -> Saved {
        (try? JSONDecoder().decode(Saved.self, from: Data(contentsOf: file))) ?? Saved()
    }
}
