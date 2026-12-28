import Contacts
import XCTest
@testable import UniHub

// Synthetic contacts: reserved example domains, numbers from the 555-01xx range.
final class ContactCardTests: XCTestCase {
    private let ada: ContactCard = {
        var card = ContactCard(given: "Ada", family: "Example", organization: "Example Labs", title: "Engineer")
        card.phones = [Value("+15550100", "mobile", id: "v-1")]
        card.emails = [Value("ada@example.com", "work", id: "v-2")]
        let home = Address(street: "1 Example Street", locality: "Springfield")
        card.addresses = [Value(home.formatted(), "home", address: home, id: "v-3")]
        return card
    }()
    private var adaOnPhone: ContactCard { ada.forPhone() }

    private func assertSame(_ expected: ContactCard, _ actual: ContactCard, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(ContactCard.same(expected, actual), "expected \(expected), got \(actual)", file: file, line: line)
    }

    private func merge(_ phone: ContactCard, _ phoneBase: ContactCard, _ server: ContactCard, _ serverBase: ContactCard) -> MergedContact {
        ContactMerge.merge(phone: phone, phoneBase: phoneBase, server: server, serverBase: serverBase)
    }

    /// The next sync, after each side was written as merged: nothing changes any more.
    private func settled(_ merged: MergedContact, file: StaticString = #filePath, line: UInt = #line) {
        let again = merge(merged.phone, merged.phone, merged.server, merged.server)
        assertSame(merged.phone, again.phone, file: file, line: line)
        assertSame(merged.server, again.server, file: file, line: line)
    }

    // MARK: Merge

    func testAnEditOnThePhoneReachesUniHubWithItsLabels() {
        var edited = adaOnPhone
        edited.middle = "M."
        edited.department = "Research"
        edited.birthday = PartialDate(year: nil, month: 12, day: 10)
        edited.phones += [Value("+15550101", "work")]
        edited.urls = [Value("https://example.com/ada", "homepage")]
        let merged = merge(edited, adaOnPhone, ada, ada)
        assertSame(edited, merged.phone)
        XCTAssertEqual(merged.server.phones.map { [$0.value, $0.label] }, [["+15550100", "mobile"], ["+15550101", "work"]])
        XCTAssertEqual(merged.server.phones[0].id, "v-1")
        XCTAssertEqual(merged.server.middle, "M.")
        XCTAssertEqual(merged.server.birthday, PartialDate(year: nil, month: 12, day: 10))
        XCTAssertEqual(merged.server.urls.map(\.label), ["homepage"])
        settled(merged)
    }

    func testAnEditInUniHubReachesThePhone() {
        var edited = ada
        edited.organization = ""
        edited.anniversary = PartialDate(year: 1835, month: 7, day: 8)
        edited.favorite = true
        edited.phones = ada.phones.map { var value = $0; value.label = "home"; return value } + [Value("+15550102", "", id: "v-9")]
        edited.nicknames = [Value("Addy")]
        let merged = merge(adaOnPhone, adaOnPhone, edited, ada)
        assertSame(edited.forPhone(), merged.phone)
        // A value without a label gets the phone's default there; the iPhone has no favourite.
        XCTAssertEqual(merged.phone.phones.map(\.label), ["home", "mobile"])
        XCTAssertFalse(merged.phone.favorite)
        assertSame(edited, merged.server)
        settled(merged)
    }

    func testALabelBothSidesChangedTakesUniHubsAndOthersReachEachSide() {
        var onPhone = adaOnPhone
        onPhone.phones = [Value("+15550100", "work")]
        onPhone.emails = [Value("ada@example.com", "custom", custom: "Club")]
        var onServer = ada
        onServer.phones = [Value("+15550100", "main", id: "v-1")]
        let merged = merge(onPhone, adaOnPhone, onServer, ada)
        XCTAssertEqual(merged.phone.phones.map(\.label), ["main"])
        XCTAssertEqual(merged.server.phones.map(\.label), ["main"])
        XCTAssertEqual(merged.server.emails.map { [$0.label, $0.custom] }, [["custom", "Club"]])
        settled(merged)
    }

    func testValuesAddedAndRemovedOnEitherSideGoOnBoth() {
        var base = ada
        base.phones = [Value("+15550100", "mobile", id: "v-1"), Value("+15550101", "home", id: "v-4"), Value("+15550102", "work", id: "v-5")]
        let phoneBase = base.forPhone()
        var phone = phoneBase
        phone.phones = phoneBase.phones.filter { $0.value != "+15550100" } + [Value("+15550103", "car")]
        var server = base
        server.phones = base.phones.filter { $0.value != "+15550101" } + [Value("+15550104", "pager", id: "v-6")]
        let merged = merge(phone, phoneBase, server, base)
        XCTAssertEqual(merged.phone.phones.map(\.value).sorted(), ["+15550102", "+15550103", "+15550104"])
        XCTAssertEqual(merged.server.phones.map(\.value).sorted(), ["+15550102", "+15550103", "+15550104"])
        settled(merged)
    }

    func testAFieldBothChangedTakesUniHubsValueAndTheNameIsOneField() {
        var onPhone = adaOnPhone
        (onPhone.given, onPhone.middle, onPhone.title, onPhone.department) = ("Adelaide", "M.", "Director", "Lab")
        var onServer = ada
        (onServer.given, onServer.family, onServer.title) = ("Ada", "Lovelace", "CTO")
        let merged = merge(onPhone, adaOnPhone, onServer, ada)
        XCTAssertEqual(merged.phone.name, Name(given: "Ada", family: "Lovelace"))
        XCTAssertEqual(merged.server.name, Name(given: "Ada", family: "Lovelace"))
        XCTAssertEqual([merged.phone.title, merged.phone.department], ["CTO", "Lab"])
        XCTAssertEqual([merged.server.title, merged.server.department], ["CTO", "Lab"])
    }

    func testANumberWrittenDifferentlyIsNotAChange() {
        var formatted = adaOnPhone
        formatted.phones = [Value("+1 555-0100", "mobile")]
        let merged = merge(formatted, adaOnPhone, ada, ada)
        XCTAssertEqual(merged.phone.phones.map(\.value), ["+1 555-0100"])
        XCTAssertEqual(merged.server.phones, [Value("+15550100", "mobile", id: "v-1")])
        assertSame(ada, merged.server)
    }

    func testAContactKnownOnlyByItsDisplayNameKeepsItUntilThePhoneRenamesIt() {
        var reception = ContactCard(display: "Example Labs Reception")
        reception.emails = [Value("desk@example.com", id: "v-1")]
        let first = merge(ContactCard(), ContactCard(), reception, ContactCard())
        XCTAssertEqual(first.phone.name, Name(given: "Example Labs Reception"))
        XCTAssertEqual(first.server.display, "Example Labs Reception")
        settled(first)
        var renamed = first.phone
        (renamed.given, renamed.family) = ("Front", "Desk")
        // Renamed on the phone: UniHub takes the parts, and its display name goes.
        XCTAssertEqual(merge(renamed, first.phone, first.server, first.server).server.name, Name(given: "Front", family: "Desk"))
    }

    func testACardJoinedForTheFirstTimeFillsBothSidesOnceAndRemovesNothing() {
        // A reinstalled app knows no last sync: both sides keep everything either has.
        var onPhone = ContactCard(given: "Ada")
        onPhone.phones = [Value("+1 555 0100", "work"), Value("+15550109", "home")]
        onPhone.emails = [Value("ADA@example.com", "home")]
        var unlabelled = ada
        unlabelled.emails = [Value("ada@example.com", "", id: "v-2")]
        let merged = merge(onPhone, ContactCard(), unlabelled, ContactCard())
        XCTAssertEqual(merged.phone.phones.map { [$0.value, $0.label] }, [["+1 555 0100", "mobile"], ["+15550109", "home"]])
        XCTAssertEqual(merged.server.phones.map { [$0.value, $0.label] }, [["+15550100", "mobile"], ["+15550109", "home"]])
        XCTAssertEqual(merged.server.emails.map { [$0.value, $0.label] }, [["ada@example.com", "home"]])
        XCTAssertEqual(merged.phone.family, "Example")
        XCTAssertEqual(merged.phone.addresses.count, 1)
        settled(merged)
    }

    func testWhatTheIPhoneCannotHoldStaysInUniHub() {
        var many = ada
        many.nicknames = [Value("Addy"), Value("Countess", "other_name", id: "n-2")]
        many.phones = [Value("+15550100", "mobile", preferred: true, id: "v-1")]
        many.favorite = true
        let phone = many.forPhone()
        XCTAssertEqual(phone.nicknames.map(\.value), ["Addy"])
        XCTAssertFalse(phone.phones[0].preferred)
        // Unchanged on the phone: UniHub keeps its second nickname, the preferred number and the favourite.
        let merged = merge(phone, phone, many, many)
        assertSame(many, merged.server)
        settled(merged)
    }

    func testAPOBoxBecomesALineOfTheStreetAndIsNoChange() {
        let parts = Address(poBox: "PO 7", street: "1 Example Street", locality: "Springfield", postalCode: "12345")
        var card = ada
        card.addresses = [Value(parts.formatted(), "work", address: parts, id: "a-1")]
        let phone = card.forPhone()
        XCTAssertEqual(phone.addresses[0].address?.street, "PO 7\n1 Example Street")
        XCTAssertEqual(phone.addresses[0].value, parts.formatted())
        assertSame(card, merge(phone, phone, card, card).server)
    }

    // MARK: Server input

    func testTheServerGetsWhatItCanKeep() {
        var card = ContactCard(given: "  Ada  ", organization: String(repeating: "x", count: 300))
        card.phones = [Value(String(repeating: "5", count: 65)), Value("+15550100", "boat")]
        card.emails = [Value("ada@example.com", "custom", custom: " ")]
        let sent = card.forServer()
        XCTAssertEqual(sent.given, "Ada")
        XCTAssertEqual(sent.organization.count, ContactCard.textMax)
        // A number too long for UniHub stays on the phone; an unknown label is none.
        XCTAssertEqual(sent.phones.map { [$0.value, $0.label] }, [["+15550100", ""]])
        XCTAssertEqual(sent.emails.map(\.label), [""])
    }

    func testTheApisContactReadsAndWritesEveryField() throws {
        let json: [String: Any] = [
            "id": "c-1", "version": 3,
            "name": ["display": NSNull(), "given": "Ada", "family": "Example", "middle": NSNull(), "prefix": "Dr.", "suffix": NSNull()] as [String: Any],
            "organization": ["name": "Example Labs", "department": "Research"], "job_title": "Engineer",
            "birthday": ["year": NSNull(), "month": 12, "day": 10] as [String: Any], "anniversary": "1835-07-08", "is_favorite": true,
            "notes": "Stays in UniHub",
            "phones": [["id": "v-1", "value": "+15550100", "label": "work_mobile", "custom_label": NSNull(), "preferred": true] as [String: Any]],
            "emails": [["id": "v-2", "value": "ada@example.com", "label": "custom", "custom_label": "Club", "preferred": false] as [String: Any]],
            "addresses": [["id": "v-3", "street": "1 Example Street", "locality": "Springfield", "label": "home", "preferred": false] as [String: Any]],
            "nicknames": ["Addy"],
        ]
        let card = ContactCard(json: json)
        XCTAssertEqual(card.birthday, PartialDate(year: nil, month: 12, day: 10))
        XCTAssertEqual(card.anniversary, PartialDate(year: 1835, month: 7, day: 8))
        XCTAssertEqual(card.phones, [Value("+15550100", "work_mobile", preferred: true, id: "v-1")])
        XCTAssertEqual(card.emails.first?.custom, "Club")
        XCTAssertEqual(card.addresses.first?.value, "1 Example Street\nSpringfield")
        XCTAssertEqual(card.nicknames.map(\.value), ["Addy"])
        let body = card.json()
        XCTAssertNil(body["notes"])
        XCTAssertEqual(body["birthday"] as? String, "--12-10")
        let address = try XCTUnwrap((body["addresses"] as? [[String: Any]])?.first)
        XCTAssertEqual(address["street"] as? String, "1 Example Street")
        XCTAssertEqual(address["id"] as? String, "v-3")
        XCTAssertEqual(ContactCard(json: body), card)
    }

    func testDatesAreRealCalendarDates() {
        XCTAssertEqual(PartialDate.parse("--02-29"), PartialDate(year: nil, month: 2, day: 29))
        XCTAssertNil(PartialDate.parse("2023-02-29"))
        XCTAssertEqual(PartialDate.parse("20240229"), PartialDate(year: 2024, month: 2, day: 29))
        XCTAssertEqual(PartialDate.parse("1990-05-04T00:00:00Z"), PartialDate(year: 1990, month: 5, day: 4))
        XCTAssertNil(PartialDate.parse("1990-13-01"))
        XCTAssertEqual(PartialDate(year: 7, month: 1, day: 2).text(), "0007-01-02")
    }

    func testTheServersKeysDecideWhatIsTheSameValue() {
        XCTAssertEqual(ValueKind.phone.key("+1 (555) 0100"), ValueKind.phone.key("+15550100"))
        XCTAssertNotEqual(ValueKind.phone.key("+15550100"), ValueKind.phone.key("15550100"))
        XCTAssertEqual(ValueKind.email.key(" Ada@Example.com "), "ada@example.com")
        XCTAssertEqual(ValueKind.url.key("HTTPS://example.com/ada//"), "example.com/ada")
        XCTAssertEqual(ValueKind.related.key("Ben\u{2003}\u{A0}Example"), "ben example")
        XCTAssertEqual(ValueKind.phone.key("ext"), "raw:ext")
    }

    // MARK: The iPhone's cards

    func testAUniHubContactWrittenToAnIPhoneCardReadsBackAsWritten() {
        var card = ada
        card.middle = "M."
        card.prefix = "Dr."
        card.department = "Research"
        card.birthday = PartialDate(year: nil, month: 12, day: 10)
        card.anniversary = PartialDate(year: 1835, month: 7, day: 8)
        card.phones += [Value("+15550101", "work_mobile"), Value("+15550102", "home_fax"), Value("+15550103", "custom", custom: "Boat"), Value("+15550104")]
        card.emails += [Value("ada@example.org", "mobile")]
        card.urls = [Value("https://example.com/ada", "homepage"), Value("https://blog.example.com", "blog")]
        card.impp = [Value("xmpp:ada@example.org", "work"), Value("skype:ada.example"), Value("signal:ada")]
        card.related = [Value("Ben Example", "brother"), Value("Cy Example", "colleague"), Value("Dee Example", "custom", custom: "Godmother")]
        card.nicknames = [Value("Addy")]
        let phone = card.forPhone()
        let contact = CNMutableContact()
        contact.dates = [CNLabeledValue(label: "Graduation", value: NSDateComponents())]
        ContactPhone.write(phone, marker: ContactPhone.marker(scope: "s1", key: "c-1"), to: contact)
        let read = ContactPhone.card(contact)
        assertSame(phone, read)
        XCTAssertEqual(read.phones.first { $0.value == "+15550101" }?.label, "work_mobile")
        XCTAssertEqual(read.related.first { $0.value == "Cy Example" }?.label, "colleague")
        // The marker is not a web address of the contact; other dates stay on the card.
        XCTAssertEqual(read.urls.count, 2)
        XCTAssertEqual(ContactPhone.keys(contact, scope: "s1"), ["c-1"])
        XCTAssertEqual(ContactPhone.keys(contact, scope: "s2"), [])
        XCTAssertTrue(contact.dates.contains { $0.label == "Graduation" })
    }

    func testWhatACardHoldsBeyondWhatUniHubWrote() {
        XCTAssertFalse(adaOnPhone.holdsMore(than: [adaOnPhone]))
        // Written otherwise, relabelled or emptied is not more.
        var card = adaOnPhone
        card.phones = [Value("+1 555 0100", "home")]
        card.title = ""
        XCTAssertFalse(card.holdsMore(than: [adaOnPhone]))
        let changes: [(inout ContactCard) -> Void] = [
            { $0.phones.append(Value("+15550101", "mobile")) }, { $0.emails[0] = Value("own@example.com", "work") }, { $0.title = "Pilot" },
            { $0.nicknames = [Value("Addie")] }, { $0.birthday = PartialDate(year: nil, month: 12, day: 10) },
        ]
        for change in changes {
            var more = adaOnPhone
            change(&more)
            XCTAssertTrue(more.holdsMore(than: [adaOnPhone]))
            // Two of UniHub's cards merged into one hold nothing of the person's own.
            XCTAssertFalse(more.holdsMore(than: [adaOnPhone, more]))
        }
    }

    func testIOSLabelsAreUniHubsLabels() {
        XCTAssertEqual(ContactPhone.label(CNLabelPhoneNumberMobile, .phone).0, "mobile")
        XCTAssertEqual(ContactPhone.label(CNLabelHome, .email).0, "home")
        XCTAssertEqual(ContactPhone.label(CNLabelContactRelationSpouse, .related).0, "spouse")
        XCTAssertEqual(ContactPhone.label("Referred by", .related).0, "referred_by")
        XCTAssertEqual(ContactPhone.label(CNLabelPhoneNumberiPhone, .phone).1, "iPhone")
        XCTAssertEqual(ContactPhone.label("_$!<School>!$_", .email).1, "School")
        XCTAssertEqual(ContactPhone.label(nil, .phone).0, "")
    }

    func testAPictureMovesOneWayAndARemovalOnThePhoneIsPutBack() {
        func step(_ phone: String, _ phoneBase: String, _ server: String, _ serverBase: String, editable: Bool = true) -> ContactsSync.PhotoStep {
            ContactsSync.photoStep(phone: phone, phoneBase: phoneBase, server: server, serverBase: serverBase, editable: editable)
        }
        XCTAssertEqual(step("p1", "p1", "e1", "e1"), .none)
        XCTAssertEqual(step("p1", "p1", "e2", "e1"), .download)
        XCTAssertEqual(step("p2", "p1", "e1", "e1"), .upload)
        // Changed on both sides: UniHub's.
        XCTAssertEqual(step("p2", "p1", "e2", "e1"), .download)
        XCTAssertEqual(step("", "p1", "e1", "e1"), .download)
        XCTAssertEqual(step("p2", "p1", "e1", "e1", editable: false), .download)
    }
}
