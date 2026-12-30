import Contacts
import UIKit
import XCTest
@testable import UniHub

/// The sync against the simulator's own address book (the workflow grants the app access to it) and a stand-in
/// server. Synthetic contacts only; the simulator's sample cards are the person's own and must stay untouched.
@MainActor
final class ContactsSyncTests: XCTestCase {
    private final class Access {
        var status = CNAuthorizationStatus.authorized
    }

    private let origin = "https://unihub.example.com"
    private let store = CNContactStore()
    private let access = Access()
    private var file: URL!
    private var server: FakeUniHub!
    private var scope: SessionScope!
    private var sync: ContactsSync!

    override func setUp() async throws {
        XCTAssertEqual(CNContactStore.authorizationStatus(for: .contacts), .authorized, "The workflow grants the app the simulator's contacts")
        try clean()
        file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        server = FakeUniHub()
        scope = SessionScope()
        let box = self.access
        sync = ContactsSync(origin: origin, server: server, scope: scope, store: store, file: file, access: { box.status })
    }

    override func tearDown() async throws {
        XCTAssertFalse(server.log.contains { $0.hasPrefix("DELETE") }, "Nothing on the iPhone deletes anything in UniHub")
        try clean()
    }

    // MARK: Both ways

    func testContactsGoBothWays() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100", photo: "e1")
        server.photos["c-1"] = picture(.systemTeal)
        let own = try ownCards()

        let answer = await sync.answer("enable")
        XCTAssertEqual(answer["ok"] as? Bool, true, "\(answer)")
        let ada = try XCTUnwrap(try mine().first)
        XCTAssertEqual(ada.givenName, "Ada")
        XCTAssertNotNil(ada.imageData, "UniHub's picture reaches the phone")
        XCTAssertTrue(try inGroup().contains(ada.identifier))
        XCTAssertEqual(((answer["state"] as? [String: Any])?["count"]) as? Int, 1)

        // An edit on the phone and one in UniHub, of different fields.
        let edited = ada.mutableCopy() as! CNMutableContact
        edited.jobTitle = "Engineer"
        try save { $0.update(edited) }
        server.change("c-1") { $0["organization"] = ["name": "Example Labs", "department": NSNull()] as [String: Any] }
        await sync.sync()
        XCTAssertEqual(server.contacts["c-1"]?["job_title"] as? String, "Engineer")
        XCTAssertEqual(server.contacts["c-1"]?["notes"] as? String, "Only in UniHub", "UniHub's notes are sent back as they are")
        XCTAssertEqual(try mine().first?.organizationName, "Example Labs")

        // A new card in the UniHub group goes to the person's own contacts, its picture with it.
        let ben = CNMutableContact()
        ben.givenName = "Ben"
        ben.emailAddresses = [CNLabeledValue(label: CNLabelWork, value: "ben@example.com" as NSString)]
        ben.imageData = picture(.systemOrange)
        let group = try XCTUnwrap(try store.groups(matching: nil).first { $0.name == ContactsSync.groupName })
        try save {
            $0.add(ben, toContainerWithIdentifier: nil)
            $0.addMember(ben, to: group)
        }
        await sync.sync()
        let created = try XCTUnwrap(server.contacts.values.first { ($0["name"] as? [String: Any])?["given"] as? String == "Ben" })
        let id = try XCTUnwrap(created["id"] as? String)
        XCTAssertTrue(server.log.contains("PUT /api/contacts/\(id)/photo?source=ios"))
        XCTAssertEqual(try mine().count, 2, "Ben's card is UniHub's now")
        await sync.sync()
        XCTAssertEqual(server.contacts.count, 2, "Created once")

        // Deleted in UniHub: gone from the phone. The person's own cards were never touched.
        server.contacts["c-1"] = nil
        await sync.sync()
        XCTAssertEqual(try mine().map(\.givenName), ["Ben"])
        XCTAssertEqual(try ownCards(), own)
    }

    func testAPhoneDeletionComesBackAndSendsNothing() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        let ada = try XCTUnwrap(try mine().first)
        try save { $0.delete(ada.mutableCopy() as! CNMutableContact) }
        server.log.removeAll()
        await sync.sync()
        XCTAssertEqual(try mine().map(\.givenName), ["Ada"])
        XCTAssertTrue(server.log.allSatisfy { $0.hasPrefix("GET ") }, "\(server.log)")
        XCTAssertEqual(server.contacts.count, 1)
    }

    func testAClearedCardSendsNothingAndComesBack() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        let cleared = try XCTUnwrap(try mine().first).mutableCopy() as! CNMutableContact
        (cleared.givenName, cleared.familyName, cleared.phoneNumbers) = ("", "", [])
        try save { $0.update(cleared) }
        server.log.removeAll()
        await sync.sync()
        XCTAssertTrue(server.log.allSatisfy { $0.hasPrefix("GET ") }, "\(server.log)")
        XCTAssertEqual((server.contacts["c-1"]?["name"] as? [String: Any])?["given"] as? String, "Ada")
        let ada = try XCTUnwrap(try mine().first)
        XCTAssertEqual(ada.givenName, "Ada")
        XCTAssertEqual(ada.phoneNumbers.map(\.value.stringValue), ["+15550100"])
    }

    func testASyncStoppedAtAPictureKeepsWhatItDid() async throws {
        let both: [[String: Any]] = [phone("+15550100"), phone("+15550111", "work")]
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        server.change("c-1") { $0["phones"] = both; $0["job_title"] = "Engineer" }
        server.add("c-2", given: "Ben", family: "Example", phone: "+15550101")
        _ = await sync.answer("enable")

        // UniHub drops a number and the title; the sync that brings it stops at another contact's picture.
        server.change("c-1") { $0["phones"] = [self.phone("+15550100")]; $0["job_title"] = NSNull() }
        server.change("c-2") { $0["photo"] = ["etag": "e9", "width": 8, "height": 8] as [String: Any] }
        server.photos["c-2"] = picture(.systemTeal)
        server.fail = { $0.contains("/photo") }
        await sync.sync()
        server.fail = nil
        let stopped = await sync.answer("status")["state"] as? [String: Any]
        XCTAssertEqual(stopped?["problem"] as? String, "failed")
        XCTAssertEqual(try mine().first { $0.givenName == "Ada" }?.jobTitle, "")

        // UniHub puts both back and the phone is edited elsewhere: the earlier change is no deletion on the phone.
        server.change("c-1") { $0["phones"] = both; $0["job_title"] = "Engineer" }
        let ben = try XCTUnwrap(try mine().first { $0.givenName == "Ben" }).mutableCopy() as! CNMutableContact
        ben.jobTitle = "Pilot"
        try save { $0.update(ben) }
        server.log.removeAll()
        await sync.sync()
        XCTAssertFalse(server.log.contains { $0.hasPrefix("PUT /api/contacts/c-1") }, "\(server.log)")
        XCTAssertEqual(server.contacts["c-1"]?["job_title"] as? String, "Engineer")
        XCTAssertEqual((server.contacts["c-1"]?["phones"] as? [Any])?.count, 2)
        XCTAssertEqual(server.contacts["c-2"]?["job_title"] as? String, "Pilot")
        let ada = try XCTUnwrap(try mine().first { $0.givenName == "Ada" })
        XCTAssertEqual(ada.jobTitle, "Engineer")
        XCTAssertEqual(ada.phoneNumbers.count, 2)
    }

    func testALostCreationIsNotJoinedToAnotherContactOnASharedNumber() async throws {
        _ = await sync.answer("enable")
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        let bob = CNMutableContact()
        bob.givenName = "Bob"
        bob.phoneNumbers = [CNLabeledValue(label: CNLabelHome, value: CNPhoneNumber(stringValue: "+15550100"))]
        bob.emailAddresses = [CNLabeledValue(label: CNLabelWork, value: "bob@example.com" as NSString)]
        let group = try XCTUnwrap(try store.groups(matching: nil).first { $0.name == ContactsSync.groupName })
        try save {
            $0.add(bob, toContainerWithIdentifier: nil)
            $0.addMember(bob, to: group)
        }
        server.fail = { $0.hasPrefix("POST") }
        await sync.sync()
        server.fail = nil
        await sync.sync()
        XCTAssertEqual(Set(try mine().map(\.givenName)), ["Ada", "Bob"])
        XCTAssertEqual(Set(server.contacts.values.compactMap { ($0["name"] as? [String: Any])?["given"] as? String }), ["Ada", "Bob"])
    }

    // MARK: Stops that change nothing

    func testLimitedAccessChangesNothing() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        server.change("c-1") { $0["job_title"] = "Engineer" }
        access.status = .limited
        server.log.removeAll()
        await sync.sync()
        XCTAssertEqual(server.log, [], "Not even a question to the server")
        XCTAssertEqual(try mine().first?.jobTitle, "")
        let state = await sync.answer("status")["state"] as? [String: Any]
        XCTAssertEqual(state?["problem"] as? String, "limited")
        XCTAssertEqual(state?["access"] as? String, "limited")
    }

    func testAFailedOrPartialListingChangesNothing() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        server.contacts["c-1"] = nil
        server.partialListing = true
        await sync.sync()
        XCTAssertEqual(try mine().count, 1)
        server.partialListing = false
        server.failListing = true
        await sync.sync()
        XCTAssertEqual(try mine().count, 1)
        let state = await sync.answer("status")["state"] as? [String: Any]
        XCTAssertEqual(state?["problem"] as? String, "failed")
    }

    // MARK: Whose cards

    func testAnotherPersonsCardsLeaveBeforeTheirsCome() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        let first = server.person
        server.person = "p-2"
        server.contacts = [:]
        server.add("c-2", given: "Ben", family: "Example", phone: "+15550101")
        _ = await sync.answer("enable")
        XCTAssertEqual(try mine(first).count, 0)
        XCTAssertEqual(try mine().map(\.givenName), ["Ben"])
        XCTAssertFalse(server.log.contains { $0.contains("c-1") && !$0.hasPrefix("GET") })
    }

    func testABookTheyMayNotEditIsPutBackAndOneTheyMayIsChanged() async throws {
        server.books = [FakeUniHub.Book(id: "b-1", name: "Team", permission: "read"), FakeUniHub.Book(id: "b-2", name: "Sales", permission: "edit")]
        server.add("k-1", given: "Kim", family: "Example", phone: "+15550102", book: "b-1")
        server.add("k-2", given: "Lee", family: "Example", phone: "+15550103", book: "b-2")
        _ = await sync.answer("enable")
        for card in try mine() {
            let edited = card.mutableCopy() as! CNMutableContact
            edited.jobTitle = "Changed on the phone"
            try save { $0.update(edited) }
        }
        await sync.sync()
        let titles = Dictionary(try mine().map { ($0.givenName, $0.jobTitle) }, uniquingKeysWith: { a, _ in a })
        XCTAssertEqual(titles, ["Kim": "", "Lee": "Changed on the phone"])
        XCTAssertEqual(try raw(ContactPhone.fetchKeys).filter { !ContactPhone.isMarked($0) && $0.jobTitle == "Changed on the phone" }.map(\.givenName), ["Kim"],
                       "What they wrote stays, on a card of their own")
        XCTAssertFalse(server.log.contains { $0.hasPrefix("PUT /api/address-books/b-1/") })
        XCTAssertEqual(server.books[1].contacts["k-2"]?["job_title"] as? String, "Changed on the phone")
    }

    /// The person's own card merged into one of a book they may only read, in the Contacts app: UniHub cannot take their
    /// values, so they stay in a card of their own, and UniHub's card is there again and follows the book.
    func testACardOfAReadOnlyBookMergedWithThePersonsOwnKeepsTheirValues() async throws {
        server.books = [FakeUniHub.Book(id: "b-1", name: "Team", permission: "read")]
        server.add("k-1", given: "Kim", family: "Example", phone: "+15550102", book: "b-1")
        server.add("k-2", given: "Lee", family: "Example", phone: "+15550103", book: "b-1")
        _ = await sync.answer("enable")
        func addOwn(_ name: String, _ number: String) throws {
            let card = try XCTUnwrap(try mine().first { $0.givenName == name }).mutableCopy() as! CNMutableContact
            card.phoneNumbers.append(CNLabeledValue(label: CNLabelHome, value: CNPhoneNumber(stringValue: number)))
            card.emailAddresses = [CNLabeledValue(label: CNLabelHome, value: "\(name.lowercased()).own@example.com" as NSString)]
            try save { $0.update(card) }
        }
        func numbers(_ cards: [CNContact]) -> [String: [String]] {
            Dictionary(cards.map { ($0.givenName, $0.phoneNumbers.map(\.value.stringValue)) }, uniquingKeysWith: +)
        }
        func own() throws -> [CNContact] {
            try raw(ContactPhone.fetchKeys).filter { !ContactPhone.isMarked($0) && $0.emailAddresses.contains { ($0.value as String).hasSuffix(".own@example.com") } }
        }
        try addOwn("Kim", "+15550199")
        await sync.sync()
        XCTAssertEqual(numbers(try own()), ["Kim": ["+15550102", "+15550199"]], "Nothing of theirs is removed")
        XCTAssertEqual(numbers(try mine()), ["Kim": ["+15550102"], "Lee": ["+15550103"]])
        XCTAssertEqual(try own().first?.phoneNumbers.count, 2)
        XCTAssertTrue(Set(try inGroup()).isDisjoint(with: try own().map(\.identifier)))

        // A later change in the book reaches UniHub's card, and nothing is made twice.
        server.books[0].contacts["k-1"]?["job_title"] = "Engineer"
        await sync.sync()
        XCTAssertEqual(try mine().map(\.jobTitle).sorted(), ["", "Engineer"])
        XCTAssertEqual([try own().count, try own().first?.phoneNumbers.count], [1, 2])

        // Nothing says any more what UniHub wrote (a reinstall): what the book does not hold is the person's.
        try addOwn("Lee", "+15550198")
        try FileManager.default.removeItem(at: file)
        _ = await sync.answer("enable")
        XCTAssertEqual(numbers(try own()), ["Kim": ["+15550102", "+15550199"], "Lee": ["+15550103", "+15550198"]])
        XCTAssertEqual(numbers(try mine()), ["Kim": ["+15550102"], "Lee": ["+15550103"]])
        XCTAssertFalse(server.log.contains { !$0.hasPrefix("GET ") }, "Nothing goes to UniHub")
    }

    /// The address book may give a field back in its own way: that is no change of the person's.
    func testAFullCardOfAReadOnlyBookStaysOneCard() async throws {
        server.books = [FakeUniHub.Book(id: "b-1", name: "Team", permission: "read")]
        server.add("k-1", given: "Kim ", family: "Exa\u{308}mple", phone: "+49 (0)30 / 123-45;ext=7", photo: "e1", book: "b-1")
        server.photos["k-1"] = picture(.systemTeal)
        func value(_ text: String, _ label: String, _ custom: String? = nil) -> [String: Any] {
            ["id": "x" + text, "value": text, "label": label, "custom_label": custom ?? NSNull(), "preferred": false]
        }
        let fields: [String: Any] = [
            "birthday": "--02-29", "anniversary": "--12-10",
            "emails": [value("Kim@Example.com", ""), value("kim@example.com", "custom", "Club")],
            "urls": [value("HTTPS://Example.com/", "blog"), value("example.com", "homepage")],
            "impp": [value("Skype:Kim.One", "home"), value("matrix:u/kim:example.com", ""), value("just-a-name", "other"), value("XMPP:kim@example.com", "work")],
            "related": [value("Lee  Example", "domestic_partner"), value("Ann", "custom", "Boss")],
            "nicknames": [value("K", "initials"), value("Kimmy", "short_name")],
            "addresses": [
                ["id": "a", "label": "home", "preferred": true, "po_box": "PO 7", "extended": "Flat 2", "street": "Main St 1\r\n2nd floor", "locality": "Town", "region": "", "postal_code": "123", "country": ""] as [String: Any],
                ["id": "b", "label": "", "preferred": false, "street": "Only street"] as [String: Any],
            ],
        ]
        for (name, content) in fields { server.books[0].contacts["k-1"]?[name] = content }
        _ = await sync.answer("enable")
        let (card, all) = (try mine().map(\.identifier), try raw(ContactPhone.fetchKeys).count)
        XCTAssertEqual(card.count, 1)
        for _ in 0..<3 { await sync.sync() }
        XCTAssertEqual([try mine().map(\.identifier) == card, try raw(ContactPhone.fetchKeys).count == all], [true, true])
        try FileManager.default.removeItem(at: file)
        _ = await sync.answer("enable")
        await sync.sync()
        XCTAssertEqual([try mine().map(\.identifier) == card, try raw(ContactPhone.fetchKeys).count == all], [true, true], "Also after a reinstall")
    }

    /// iCloud shows the cards of one iPhone on the person's other one.
    func testAPictureAnotherIPhoneWroteIsNotThePersonsOwn() async throws {
        server.books = [FakeUniHub.Book(id: "b-1", name: "Company", permission: "read")]
        server.add("k-1", given: "Kim", family: "Example", phone: "+15550102", book: "b-1")
        let otherFile = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        defer { try? FileManager.default.removeItem(at: otherFile) }
        let box = access
        let other = ContactsSync(origin: origin, server: server, scope: scope, store: store, file: otherFile, access: { box.status })
        _ = await sync.answer("enable")
        _ = await other.answer("enable")
        let all = try raw(ContactPhone.fetchKeys).count
        server.books[0].contacts["k-1"]?["photo"] = ["etag": "e1", "width": 8, "height": 8] as [String: Any]
        server.photos["k-1"] = picture(.systemTeal)
        await sync.sync()
        await other.sync()
        XCTAssertEqual([try mine().count, try raw(ContactPhone.fetchKeys).count], [1, all])
    }

    // MARK: Removal, from the phone only

    func testRemoveTakesOnlyThePhonesCopies() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        let own = try ownCards()
        _ = await sync.answer("enable")
        let answer = await sync.answer("remove")
        XCTAssertEqual(answer["ok"] as? Bool, true)
        XCTAssertEqual((answer["state"] as? [String: Any])?["enabled"] as? Bool, false)
        XCTAssertEqual(try mine().count, 0)
        XCTAssertEqual(server.contacts.count, 1)
        XCTAssertEqual(try ownCards(), own)
        await sync.sync()
        XCTAssertEqual(try mine().count, 0, "Off stays off")
    }

    func testRemoveAndSignOutFindTheCardsAfterAReinstall() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        try FileManager.default.removeItem(at: file)
        let answer = await sync.answer("remove")
        XCTAssertEqual(answer["ok"] as? Bool, true)
        XCTAssertEqual(try mine().count, 0)

        _ = await sync.answer("enable")
        XCTAssertEqual(try mine().count, 1)
        try FileManager.default.removeItem(at: file)
        await sync.sync()
        scope.end()
        ContactsSync.sessionEnded(store: store, file: file, access: .authorized)
        XCTAssertEqual(try mine().count, 0)
        XCTAssertEqual(server.contacts.count, 1)
    }

    func testSignOutAndAPolicyTakeTheCardsOffThePhoneOnly() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        scope.end()
        ContactsSync.sessionEnded(store: store, file: file, access: .authorized)
        XCTAssertEqual(try mine().count, 0)

        await sync.sync()
        XCTAssertEqual(try mine().count, 1, "Signed in again: back")
        server.refuseContacts = true
        await sync.sync()
        XCTAssertEqual(try mine().count, 0)
        XCTAssertEqual(server.contacts.count, 1)
        server.refuseContacts = false
        await sync.sync()
        XCTAssertEqual(try mine().count, 1, "Allowed again: back")
    }

    /// The person's own card of the same contact, merged into UniHub's in the Contacts app.
    func testACardMergedWithThePersonsOwnStaysAsTheirs() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        server.add("c-2", given: "Ben", family: "Example", phone: "+15550101", photo: "e1")
        server.photos["c-2"] = picture(.systemTeal)
        server.add("c-3", given: "Cy", family: "Example", phone: "+15550102")
        _ = await sync.answer("enable")
        func merge(_ name: String) throws {
            let card = try XCTUnwrap(try mine().first { $0.givenName == name }).mutableCopy() as! CNMutableContact
            card.emailAddresses = [CNLabeledValue(label: CNLabelHome, value: "\(name.lowercased()).own@example.com" as NSString)]
            card.socialProfiles = [CNLabeledValue(label: nil, value: CNSocialProfile(urlString: nil, username: name, userIdentifier: nil, service: "Example"))]
            try save { $0.update(card) }
        }
        // UniHub has got what it takes of Ada's by now, and no longer has the contact.
        try merge("Ada")
        await sync.sync()
        XCTAssertEqual((server.contacts["c-1"]?["emails"] as? [Any])?.count, 1)
        server.contacts["c-1"] = nil
        await sync.sync()
        // Cy's was merged just before the sign-out.
        try merge("Cy")
        scope.end()
        ContactsSync.sessionEnded(store: store, file: file, access: .authorized)

        XCTAssertEqual(try mine().count, 0, "Nothing of UniHub's is left")
        let own = try raw(ContactPhone.fetchKeys).filter { $0.emailAddresses.contains { ($0.value as String).hasSuffix(".own@example.com") } }
        XCTAssertEqual(Set(own.map(\.givenName)), ["Ada", "Cy"])
        XCTAssertTrue(own.allSatisfy { $0.socialProfiles.count == 1 && $0.phoneNumbers.count == 1 })
        // Out of the group, so the next person's sync does not take them for new cards.
        XCTAssertTrue(Set(try inGroup()).isDisjoint(with: own.map(\.identifier)))
    }

    func testCardsLeftWithoutAccessGoAtTheNextStartThatHasIt() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        ContactsSync.removeLeftBehind(store: store, file: file, access: .authorized)
        XCTAssertEqual(try mine().count, 1, "A session still on keeps them")
        // Access taken away before the sign-out.
        scope.end()
        ContactsSync.sessionEnded(store: store, file: file, access: .denied)
        XCTAssertEqual(try mine().count, 1)
        ContactsSync.removeLeftBehind(store: store, file: file, access: .limited)
        XCTAssertEqual(try mine().count, 1)
        ContactsSync.removeLeftBehind(store: store, file: file, access: .authorized)
        XCTAssertEqual(try mine().count, 0)
        XCTAssertEqual(server.contacts.count, 1)
    }

    func testAnotherPersonWithoutContactsHereStillClearsTheLastOnes() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        let first = server.person
        server.person = "p-2"
        await sync.sync()
        XCTAssertEqual(try mine(first).count, 0)
    }

    func testASyncThatBeginsWhileTurningOffDoesNotTurnItOnAgain() async throws {
        server.add("c-1", given: "Ada", family: "Example", phone: "+15550100")
        _ = await sync.answer("enable")
        server.change("c-1") { $0["job_title"] = "Engineer" }
        server.log.removeAll()
        var overtaking: Task<Void, Never>?
        // UniHub is left while the page's question waits for its first answer; the sync is at the listing by then.
        server.whileAnswering = { [server, sync] in
            guard overtaking == nil else { return }
            overtaking = Task { await sync?.sync() }
            for _ in 0..<1000 where server?.log.contains(where: { $0.hasPrefix("GET /api/contacts?") }) == false { await Task.yield() }
        }
        let answer = await sync.answer("remove")
        await overtaking?.value
        XCTAssertNotNil(overtaking)
        XCTAssertEqual((answer["state"] as? [String: Any])?["enabled"] as? Bool, false)
        await sync.sync()
        let state = await sync.answer("status")["state"] as? [String: Any]
        XCTAssertEqual(state?["enabled"] as? Bool, false)
        XCTAssertEqual(try mine().count, 0)
    }

    // MARK: Helpers

    private func save(_ build: (CNSaveRequest) -> Void) throws {
        let request = CNSaveRequest()
        build(request)
        try store.execute(request)
    }

    private func raw(_ keys: [CNKeyDescriptor]) throws -> [CNContact] {
        let request = CNContactFetchRequest(keysToFetch: keys)
        request.unifyResults = false
        var found: [CNContact] = []
        try store.enumerateContacts(with: request) { contact, _ in found.append(contact) }
        return found
    }

    /// The cards of one person of this server, as the sync marks them.
    private func mine(_ person: String? = nil) throws -> [CNContact] {
        let scope = ContactsSync.scope(origin: origin, person: person ?? server.person)
        return try raw(ContactPhone.fetchKeys + [CNContactImageDataKey as CNKeyDescriptor]).filter { !ContactPhone.keys($0, scope: scope).isEmpty }
    }

    private func ownCards() throws -> [String] {
        try raw(ContactPhone.fetchKeys).filter { !ContactPhone.isMarked($0) }.map { "\($0.identifier) \($0.givenName) \($0.phoneNumbers.count)" }.sorted()
    }

    private func inGroup() throws -> [String] {
        guard let group = try store.groups(matching: nil).first(where: { $0.name == ContactsSync.groupName }) else { return [] }
        let request = CNContactFetchRequest(keysToFetch: [CNContactIdentifierKey] as [CNKeyDescriptor])
        request.predicate = CNContact.predicateForContactsInGroup(withIdentifier: group.identifier)
        request.unifyResults = false
        var ids: [String] = []
        try store.enumerateContacts(with: request) { contact, _ in ids.append(contact.identifier) }
        return ids
    }

    /// Everything a test made: UniHub's cards, and cards with a synthetic address or number.
    private func clean() throws {
        let doomed = try raw([CNContactIdentifierKey, CNContactUrlAddressesKey, CNContactEmailAddressesKey, CNContactPhoneNumbersKey] as [CNKeyDescriptor]).filter { contact in
            ContactPhone.isMarked(contact) || contact.emailAddresses.contains { ($0.value as String).hasSuffix("@example.com") }
                || contact.phoneNumbers.contains { $0.value.stringValue.hasPrefix("+155501") }
        }
        guard !doomed.isEmpty else { return }
        try save { request in doomed.forEach { request.delete($0.mutableCopy() as! CNMutableContact) } }
    }

    private func phone(_ value: String, _ label: String = "mobile") -> [String: Any] {
        ["id": "v-" + value, "value": value, "label": label, "preferred": false]
    }

    private func picture(_ color: UIColor) -> Data {
        UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).pngData { context in
            color.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 8, height: 8))
        }
    }
}

/// A UniHub server of one person, with the contact routes the sync uses (api/src/routes/contacts*.ts, address-books.ts).
@MainActor
final class FakeUniHub: ContactsServer {
    struct Book {
        let id: String
        let name: String
        let permission: String
        var contacts: [String: [String: Any]] = [:]
    }

    var person = "p-1"
    var contacts: [String: [String: Any]] = [:]
    var books: [Book] = []
    var photos: [String: Data] = [:]
    var refuseContacts = false
    var failListing = false
    var partialListing = false
    /// Requests ("PUT /api/…") lost on the network.
    var fail: ((String) -> Bool)?
    /// Runs while a request is on its way.
    var whileAnswering: (() async -> Void)?
    var log: [String] = []
    private var next = 100

    func add(_ id: String, given: String, family: String, phone: String, photo: String? = nil, book: String? = nil) {
        let contact: [String: Any] = [
            "id": id, "version": 1, "name": ["given": given, "family": family], "organization": ["name": NSNull(), "department": NSNull()],
            "job_title": NSNull(), "notes": "Only in UniHub", "categories": [String](),
            "phones": [["id": "v-" + id, "value": phone, "label": "mobile", "preferred": false] as [String: Any]],
            "photo": photo.map { ["etag": $0, "width": 8, "height": 8] as [String: Any] } ?? NSNull(),
        ]
        if let book, let index = books.firstIndex(where: { $0.id == book }) { books[index].contacts[id] = contact } else { contacts[id] = contact }
    }

    /// A change made in UniHub: a new version.
    func change(_ id: String, _ edit: (inout [String: Any]) -> Void) {
        guard var contact = contacts[id] else { return }
        edit(&contact)
        contact["version"] = (contact["version"] as? Int ?? 0) + 1
        contacts[id] = contact
    }

    func request(_ method: String, _ path: String, body: Data?, type: String) async throws -> AppSession.Answer {
        log.append("\(method) \(path)")
        if let fail, fail("\(method) \(path)") { throw URLError(.networkConnectionLost) }
        if let whileAnswering {
            await whileAnswering()
            await Task.yield()
        }
        let parts = path.split(separator: "?")[0].split(separator: "/").map(String.init)
        let sent = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        // Ids become placeholders: "api/contacts/:id/photo", "api/address-books/:book/contacts/:id".
        var route = parts
        if parts.count > 2, parts[1] == "contacts" { route[2] = ":id" }
        if parts.count > 2, parts[1] == "address-books", parts[2] != "phone" { route[2] = ":book" }
        if parts.count > 4, parts[1] == "address-books" { route[4] = ":id" }
        let book = parts.count > 2 ? parts[2] : ""
        let id = parts.count > 4 && parts[1] == "address-books" ? parts[4] : book
        switch (method, route.joined(separator: "/")) {
        case ("GET", "api/auth/me"):
            return answer(["user": ["id": person]])
        case ("GET", "api/version"):
            return answer(["app": "unihub", "features": ["contacts-vcard", "contacts-books"]])
        case ("GET", "api/contacts"):
            if refuseContacts { return answer(["code": "MODULE_DISABLED"], status: 403) }
            if failListing { return answer(["error": "down"], status: 500) }
            if partialListing { return answer(["contacts": [[String: Any]](), "has_more": true, "offset": 0]) }
            return answer(["contacts": Array(contacts.values), "has_more": false, "offset": 0])
        case ("POST", "api/contacts"):
            guard var contact = sent else { return answer([:], status: 400) }
            next += 1
            contact["id"] = "c-\(next)"
            contact["version"] = 1
            contact["photo"] = NSNull()
            contacts["c-\(next)"] = contact
            return answer(["contact": contact])
        case ("PUT", "api/contacts/:id"):
            guard let saved = write(sent, over: contacts[id]) else { return answer(["code": "VERSION_CONFLICT"], status: 409) }
            contacts[id] = saved
            return answer(["contact": saved])
        case ("GET", "api/contacts/:id/photo"), ("GET", "api/address-books/:book/contacts/:id/photo"):
            return photos[id].map { AppSession.Answer(status: 200, body: $0) } ?? answer([:], status: 404)
        case ("PUT", "api/contacts/:id/photo"):
            guard var contact = contacts[id], let body else { return answer([:], status: 404) }
            photos[id] = body
            contact["photo"] = ["etag": "e\(body.count)", "width": 8, "height": 8] as [String: Any]
            contact["version"] = (contact["version"] as? Int ?? 0) + 1
            contacts[id] = contact
            return answer(["contact": contact])
        case ("GET", "api/address-books/phone"):
            return answer(["books": books.map { ["id": $0.id, "name": $0.name] }])
        case ("GET", "api/address-books"):
            return answer(["books": books.map { ["id": $0.id, "name": $0.name, "permission": $0.permission] }])
        case ("GET", "api/address-books/:book/contacts"):
            guard let found = books.first(where: { $0.id == book }) else { return answer([:], status: 404) }
            return answer(["contacts": Array(found.contacts.values), "has_more": false, "offset": 0])
        case ("PUT", "api/address-books/:book/contacts/:id"):
            guard let index = books.firstIndex(where: { $0.id == book }) else { return answer([:], status: 404) }
            guard books[index].permission != "read" else { return answer(["code": "BOOK_FORBIDDEN"], status: 403) }
            guard let saved = write(sent, over: books[index].contacts[id]) else { return answer(["code": "VERSION_CONFLICT"], status: 409) }
            books[index].contacts[id] = saved
            return answer(["contact": saved])
        default:
            return answer(["code": "NOT_FOUND"], status: 404)
        }
    }

    // A full PUT: replaces the content, needs the current version.
    private func write(_ sent: [String: Any]?, over existing: [String: Any]?) -> [String: Any]? {
        guard var contact = sent, let existing, contact["version"] as? Int == existing["version"] as? Int else { return nil }
        contact["id"] = existing["id"]
        contact["photo"] = existing["photo"]
        contact["version"] = (existing["version"] as? Int ?? 0) + 1
        return contact
    }

    private func answer(_ json: [String: Any], status: Int = 200) -> AppSession.Answer {
        AppSession.Answer(status: status, body: (try? JSONSerialization.data(withJSONObject: json)) ?? Data())
    }
}
