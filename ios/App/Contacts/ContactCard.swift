import Foundation

/// A contact as servers with `contacts-vcard` keep it, and as the iPhone holds it: the vCard 4.0 model of
/// api/src/contracts/contacts.ts without what stays in UniHub (notes, categories, kept properties).
/// The rules are the Android app's (ContactCard.kt), so both phones treat a contact alike.
struct ContactCard: Codable, Equatable {
    /// FN as written in UniHub ('' = made from the parts); the phone never holds one.
    var display = ""
    var given = ""
    var family = ""
    var middle = ""
    var prefix = ""
    var suffix = ""
    var organization = ""
    var department = ""
    var title = ""
    var birthday: PartialDate?
    var anniversary: PartialDate?
    var favorite = false
    var emails: [Value] = []
    var phones: [Value] = []
    var addresses: [Value] = []
    var urls: [Value] = []
    var impp: [Value] = []
    var related: [Value] = []
    var nicknames: [Value] = []

    static let textMax = 255
    static let customLabelMax = 100

    subscript(kind: ValueKind) -> [Value] {
        get {
            switch kind {
            case .email: emails
            case .phone: phones
            case .address: addresses
            case .url: urls
            case .impp: impp
            case .related: related
            case .nickname: nicknames
            }
        }
        set {
            switch kind {
            case .email: emails = newValue
            case .phone: phones = newValue
            case .address: addresses = newValue
            case .url: urls = newValue
            case .impp: impp = newValue
            case .related: related = newValue
            case .nickname: nicknames = newValue
            }
        }
    }

    var name: Name {
        get { Name(display: display, given: given, family: family, middle: middle, prefix: prefix, suffix: suffix) }
        set { (display, given, family, middle, prefix, suffix) = (newValue.display, newValue.given, newValue.family, newValue.middle, newValue.prefix, newValue.suffix) }
    }

    /// What makes a contact one for UniHub (POST /api/contacts): a name, an organisation, an email or a phone number.
    var hasIdentity: Bool {
        name.parts.contains { !$0.isEmpty } || !display.isEmpty || !organization.isEmpty || !emails.isEmpty || !phones.isEmpty
    }

    func withoutIds() -> ContactCard {
        var card = self
        for kind in ValueKind.allCases { card[kind] = card[kind].map { var value = $0; value.id = nil; return value } }
        return card
    }

    /// The same content, whatever the server's value ids and however a value is written ("+1 555 0100" and "+15550100").
    static func same(_ a: ContactCard, _ b: ContactCard) -> Bool {
        var plainA = a, plainB = b
        for kind in ValueKind.allCases { plainA[kind] = []; plainB[kind] = [] }
        guard plainA == plainB else { return false }
        return ValueKind.allCases.allSatisfy { kind in
            let set = { (card: ContactCard) in Set(card[kind].map { Labelled(key: kind.key($0.value), labelling: $0.labelling) }) }
            return set(a) == set(b)
        }
    }

    /// Whether this card holds something none of `written` does: a field filled in otherwise, or another value.
    func holdsMore(than written: [ContactCard]) -> Bool {
        let texts: [KeyPath<ContactCard, String>] = [\.given, \.family, \.middle, \.prefix, \.suffix, \.organization, \.department, \.title]
        func trimmed(_ card: ContactCard, _ text: KeyPath<ContactCard, String>) -> String { card[keyPath: text].trimmingCharacters(in: .whitespacesAndNewlines) }
        if texts.contains(where: { text in !trimmed(self, text).isEmpty && !written.contains { trimmed($0, text) == trimmed(self, text) } }) { return true }
        if birthday != nil && !written.contains(where: { $0.birthday == birthday }) { return true }
        if anniversary != nil && !written.contains(where: { $0.anniversary == anniversary }) { return true }
        return ValueKind.allCases.contains { kind in
            let known = Set(written.flatMap { $0[kind] }.map { kind.key($0.value) })
            return self[kind].contains { !known.contains(kind.key($0.value)) }
        }
    }

    private struct Labelled: Hashable {
        let key: String
        let labelling: Value.Labelling
    }

    /// The card as the iPhone holds it once written (ContactPhone), so the phone's state after a sync equals what it
    /// reads back: a name known only as a display name becomes the given name, a value without a label gets the
    /// phone's default, and what the iPhone has no place for is left out: a preferred value, the favourite, every
    /// nickname but the first, and an address's PO box and extended part, which become lines of its street.
    func forPhone() -> ContactCard {
        var card = self
        card.name = name.forPhone()
        card.favorite = false
        for kind in ValueKind.allCases {
            card[kind] = card[kind].map { value in
                var value = value
                let label = (value.label == "custom" && value.custom.trimmingCharacters(in: .whitespaces).isEmpty) ? "" : value.label
                value.label = label.isEmpty ? kind.phoneDefault : label
                value.custom = value.label == "custom" ? value.custom : ""
                value.preferred = false
                value.id = nil
                if kind == .nickname { (value.label, value.custom) = ("", "") }
                if let parts = value.address {
                    var folded = parts
                    folded.street = [parts.poBox, parts.extended, parts.street].filter { !$0.isEmpty }.joined(separator: "\n")
                    (folded.poBox, folded.extended) = ("", "")
                    value.address = folded
                    value.value = folded.formatted()
                }
                return value
            }
        }
        card.nicknames = Array(card.nicknames.prefix(1))
        return card
    }

    /// What the server takes (the input contract in docs/CONTACTS.md): text within its limits, a value too long for
    /// UniHub left out (it stays on the phone), at most 100 values of a kind.
    func forServer() -> ContactCard {
        var card = self
        for path in [\ContactCard.display, \.given, \.family, \.middle, \.prefix, \.suffix, \.organization, \.department, \.title] {
            card[keyPath: path] = Self.clean(card[keyPath: path], Self.textMax)
        }
        for kind in ValueKind.allCases {
            card[kind] = Array(card[kind].compactMap { $0.forServer(kind) }.prefix(ValueKind.maxValues))
        }
        return card
    }

    /// Keys that identify the same person on both sides: an address or the end of a number, else the whole name.
    /// Only used to find again a contact the app created when the server's answer was lost.
    func identity() -> [String] {
        let keys = emails.map { "e:" + ValueKind.email.key($0.value) }.filter { $0.count > 2 } +
            phones.map { "p:" + String(ValueKind.phone.key($0.value).filter(\.isASCIIDigit).suffix(9)) }.filter { $0.count > 2 }
        if !keys.isEmpty { return keys }
        let whole = name.forPhone().parts.filter { !$0.isEmpty }.joined(separator: " ").lowercased()
        if !whole.isEmpty { return ["n:" + whole] }
        return organization.isEmpty ? [] : ["o:" + organization.lowercased()]
    }

    static func text(_ value: Any?) -> String {
        switch value {
        case let text as String: text.trimmingCharacters(in: .whitespacesAndNewlines)
        case let number as NSNumber: number.stringValue
        default: ""
        }
    }

    /// As the server reads text: trimmed, at most `max` characters (code points).
    static func clean(_ value: String, _ max: Int) -> String {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.unicodeScalars.count > max else { return text }
        var scalars = String.UnicodeScalarView()
        scalars.append(contentsOf: text.unicodeScalars.prefix(max))
        return String(scalars).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

// MARK: The API's JSON

extension ContactCard {
    /// A contact of the API (ContactRecord).
    init(json: [String: Any]) {
        self.init()
        let name = json["name"] as? [String: Any] ?? [:]
        let organization = json["organization"] as? [String: Any] ?? [:]
        display = Self.text(name["display"])
        given = Self.text(name["given"])
        family = Self.text(name["family"])
        middle = Self.text(name["middle"])
        prefix = Self.text(name["prefix"])
        suffix = Self.text(name["suffix"])
        self.organization = Self.text(organization["name"])
        department = Self.text(organization["department"])
        title = Self.text(json["job_title"])
        birthday = PartialDate.from(json["birthday"])
        anniversary = PartialDate.from(json["anniversary"])
        favorite = json["is_favorite"] as? Bool ?? false
        for kind in ValueKind.allCases {
            self[kind] = (json[kind.field] as? [Any] ?? []).compactMap { Value(kind: kind, json: $0) }
        }
    }

    /// The API's full body (ContactInput) for these fields; `ids` sends the server's value ids back.
    func json(ids: Bool = true) -> [String: Any] {
        func orNull(_ text: String) -> Any { text.isEmpty ? NSNull() : text }
        var body: [String: Any] = [
            "name": ["display": orNull(display), "given": orNull(given), "family": orNull(family),
                     "middle": orNull(middle), "prefix": orNull(prefix), "suffix": orNull(suffix)],
            "organization": ["name": orNull(organization), "department": orNull(department)],
            "job_title": orNull(title),
            "birthday": birthday.map { $0.text() } ?? NSNull(),
            "anniversary": anniversary.map { $0.text() } ?? NSNull(),
            "is_favorite": favorite,
        ]
        for kind in ValueKind.allCases { body[kind.field] = self[kind].map { $0.json(ids: ids) } }
        return body
    }
}

/// The name parts; the merge treats them as one field, as UniHub's merge does.
struct Name: Equatable {
    var display = ""
    var given = ""
    var family = ""
    var middle = ""
    var prefix = ""
    var suffix = ""

    var parts: [String] { [prefix, given, middle, family, suffix] }

    /// As the phone holds it: the parts; a name known only as a display name becomes the given name.
    func forPhone() -> Name {
        if [given, family, middle, prefix, suffix].allSatisfy(\.isEmpty) && !display.isEmpty { return Name(given: display) }
        var name = self
        name.display = ""
        return name
    }
}

/// A birthday or anniversary; `year` nil when the year is unknown.
struct PartialDate: Codable, Equatable {
    let year: Int?
    let month: Int
    let day: Int

    /// `YYYY-MM-DD` or `--MM-DD`, as the API writes it.
    func text() -> String {
        (year.map { String(format: "%04d-", $0) } ?? "--") + String(format: "%02d-%02d", month, day)
    }

    static func of(_ year: Int?, _ month: Int, _ day: Int) -> PartialDate? {
        let days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        let leap = year.map { $0 % 4 == 0 && ($0 % 100 != 0 || $0 % 400 == 0) } ?? true
        guard (1...12).contains(month), day >= 1, day <= days[month - 1], year.map({ (1...9999).contains($0) }) ?? true,
              month != 2 || day != 29 || leap else { return nil }
        return PartialDate(year: year, month: month, day: day)
    }

    /// yyyy-MM-dd, --MM-dd, yyyyMMdd and --MMdd, optionally followed by a time.
    static func parse(_ text: String) -> PartialDate? {
        let pattern = #"^(?:(\d{4})-?|--)(\d{2})-?(\d{2})(?:[T ].*)?$"#
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: trimmed, range: NSRange(trimmed.startIndex..., in: trimmed)) else { return nil }
        func group(_ index: Int) -> Int? { Range(match.range(at: index), in: trimmed).flatMap { Int(trimmed[$0]) } }
        guard let month = group(2), let day = group(3) else { return nil }
        return of(group(1), month, day)
    }

    static func from(_ json: Any?) -> PartialDate? {
        if let text = json as? String { return parse(text) }
        guard let object = json as? [String: Any], let month = object["month"] as? Int, let day = object["day"] as? Int else { return nil }
        return of(object["year"] as? Int, month, day)
    }
}

/// A postal address in the server's parts; `Value.value` holds its formatted text.
struct Address: Codable, Equatable {
    var poBox = ""
    var extended = ""
    var street = ""
    var locality = ""
    var region = ""
    var postalCode = ""
    var country = ""

    static let parts = ["po_box", "extended", "street", "locality", "region", "postal_code", "country"]

    var all: [String] { [poBox, extended, street, locality, region, postalCode, country] }
    var isEmpty: Bool { all.allSatisfy(\.isEmpty) }

    init(poBox: String = "", extended: String = "", street: String = "", locality: String = "", region: String = "", postalCode: String = "", country: String = "") {
        (self.poBox, self.extended, self.street, self.locality, self.region, self.postalCode, self.country) = (poBox, extended, street, locality, region, postalCode, country)
    }

    init(_ list: [String]) {
        self.init(poBox: list[0], extended: list[1], street: list[2], locality: list[3], region: list[4], postalCode: list[5], country: list[6])
    }

    /// As the server writes `value` (formatAddress in api/src/services/contacts.ts).
    func formatted() -> String {
        let city = [postalCode, locality].filter { !$0.isEmpty }.joined(separator: " ")
        return [poBox, extended, street, city, region, country].filter { !$0.isEmpty }.joined(separator: "\n")
    }
}

/// One labelled value: `label` is the server's ('' none, 'custom' with `custom`); `id` the server's row.
struct Value: Codable, Equatable {
    var value: String
    var label = ""
    var custom = ""
    var preferred = false
    var address: Address?
    var id: String?

    /// The label, custom label and preference: a change of any of them is a change of the value.
    struct Labelling: Hashable {
        let label: String
        let custom: String
        let preferred: Bool
    }

    var labelling: Labelling { Labelling(label: label, custom: custom, preferred: preferred) }

    func forServer(_ kind: ValueKind) -> Value? {
        var copy = self
        copy.label = kind.labels.contains(label) && (label != "custom" || !custom.trimmingCharacters(in: .whitespaces).isEmpty) ? label : ""
        copy.custom = copy.label == "custom" ? ContactCard.clean(custom, ContactCard.customLabelMax) : ""
        if kind == .address {
            let parts = address ?? Address(street: value)
            let cleaned = Address(parts.all.enumerated().map { ContactCard.clean($1, $0 == 2 ? 1000 : ContactCard.textMax) })
            let trimmed = Address(parts.all.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) })
            // A part too long for UniHub would be refused with the whole contact: the address stays on the phone.
            guard !cleaned.isEmpty, cleaned == trimmed else { return nil }
            copy.address = cleaned
            copy.value = cleaned.formatted()
            return copy
        }
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.unicodeScalars.count <= kind.limit else { return nil }
        copy.value = text
        return copy
    }

    func json(ids: Bool) -> [String: Any] {
        var body: [String: Any] = ["label": label, "custom_label": label == "custom" ? custom : NSNull(), "preferred": preferred]
        if ids, let id { body["id"] = id }
        if let address {
            for (name, part) in zip(Address.parts, address.all) { body[name] = part.isEmpty ? NSNull() : part }
        } else {
            body["value"] = value
        }
        return body
    }

    init(_ value: String, _ label: String = "", custom: String = "", preferred: Bool = false, address: Address? = nil, id: String? = nil) {
        (self.value, self.label, self.custom, self.preferred, self.address, self.id) = (value, label, custom, preferred, address, id)
    }

    init?(kind: ValueKind, json: Any) {
        if let text = json as? String {
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return nil }
            self.init(trimmed)
            return
        }
        guard let object = json as? [String: Any] else { return nil }
        let label = ContactCard.text(object["label"]).lowercased()
        let address = kind == .address ? Address(Address.parts.map { ContactCard.text(object[$0]) }) : nil
        let parts = address.flatMap { $0.isEmpty ? nil : $0 }
        let value = parts?.formatted() ?? ContactCard.text(object["value"])
        guard !value.isEmpty else { return nil }
        let id = ContactCard.text(object["id"])
        self.init(value, label, custom: label == "custom" ? ContactCard.text(object["custom_label"]) : "",
                  preferred: object["preferred"] as? Bool ?? false, address: parts, id: id.isEmpty ? nil : id)
    }
}

/// The kinds of labelled values both sides keep, with the server's labels and limits (api/src/services/contacts.ts).
enum ValueKind: String, CaseIterable, Codable {
    case email, phone, address, url, impp, related, nickname

    static let maxValues = 100

    var field: String {
        switch self {
        case .email: "emails"
        case .phone: "phones"
        case .address: "addresses"
        case .url: "urls"
        case .impp: "impp"
        case .related: "related"
        case .nickname: "nicknames"
        }
    }

    var limit: Int {
        switch self {
        case .email, .nickname: 255
        case .phone: 64
        default: 2048
        }
    }

    var labels: Set<String> {
        switch self {
        case .email: ["", "home", "work", "mobile", "other", "custom"]
        case .phone: ["", "mobile", "home", "work", "main", "home_fax", "work_fax", "other_fax", "pager", "work_mobile", "work_pager",
                      "callback", "car", "company_main", "isdn", "radio", "telex", "tty_tdd", "assistant", "mms", "other", "custom"]
        case .address, .impp: ["", "home", "work", "other", "custom"]
        case .url: ["", "homepage", "blog", "profile", "home", "work", "ftp", "other", "custom"]
        case .related: ["", "assistant", "brother", "child", "domestic_partner", "father", "friend", "manager", "mother", "parent", "partner",
                        "referred_by", "relative", "sister", "spouse", "contact", "acquaintance", "met", "co_worker", "colleague", "co_resident",
                        "neighbor", "sibling", "kin", "muse", "crush", "date", "sweetheart", "me", "agent", "emergency", "other", "custom"]
        case .nickname: ["", "other_name", "maiden_name", "short_name", "initials", "custom"]
        }
    }

    /// The label a value without one gets on the phone.
    var phoneDefault: String {
        switch self {
        case .phone: "mobile"
        case .related, .nickname: ""
        default: "other"
        }
    }

    /// A value's identity within its kind, as the server decides it (valueIdentity in api/src/services/contact-keys.ts).
    func key(_ value: String) -> String {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        let full: String
        switch self {
        case .email:
            full = text.lowercased()
        case .phone:
            let digits = text.filter(\.isASCIIDigit)
            full = digits.isEmpty ? "" : (text.hasPrefix("+") ? "+" : "") + digits
        case .url:
            full = text.lowercased()
                .replacingOccurrences(of: "^[a-z][a-z0-9+.-]*://", with: "", options: .regularExpression)
                .replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
        default:
            full = Self.collapseSpaces(text.lowercased())
        }
        return full.isEmpty ? "raw:" + text.lowercased() : full
    }

    // JavaScript's \s (contact-keys.ts textKey).
    private static func collapseSpaces(_ text: String) -> String {
        let spaces: Set<Unicode.Scalar> = ["\t", "\n", "\u{0B}", "\u{0C}", "\r", " ", "\u{A0}", "\u{1680}", "\u{2028}", "\u{2029}", "\u{202F}", "\u{205F}", "\u{3000}", "\u{FEFF}"]
        var result = String.UnicodeScalarView()
        var space = false
        for scalar in text.unicodeScalars {
            if spaces.contains(scalar) || (0x2000...0x200A).contains(scalar.value) {
                if !space { result.append(" ") }
                space = true
            } else {
                result.append(scalar)
                space = false
            }
        }
        return String(result)
    }
}

private extension Character {
    var isASCIIDigit: Bool { ("0"..."9").contains(self) }
}

/// What a sync writes: the phone's copy and the server's contact.
struct MergedContact {
    let phone: ContactCard
    let server: ContactCard
}

enum ContactMerge {
    /// Each side takes the other's changes since the last sync; each side's change is found against its own state of
    /// the last sync, so the two sides may write a value differently without that counting as a change.
    ///
    /// - The name (all its parts), organisation, department, job title, birthday, anniversary and favourite: a field
    ///   both sides changed takes UniHub's value.
    /// - Lists merge value by value (ValueKind.key): each side's additions and removals reach the other, and so do label
    ///   changes; a label both sides changed takes UniHub's. A value both sides added is kept once, with UniHub's label
    ///   unless UniHub has none.
    ///
    /// A contact seen for the first time on both sides merges against empty states: each side fills in what the other
    /// lacks, UniHub's value wins where both have one.
    static func merge(phone: ContactCard, phoneBase: ContactCard, server: ContactCard, serverBase: ContactCard) -> MergedContact {
        func field<T: Equatable>(_ p: T, _ pb: T, _ s: T, _ sb: T) -> (T, T) {
            let serverChanged = s != sb
            return (serverChanged ? s : p, p != pb && !serverChanged ? p : s)
        }
        // The phone holds the parts only, so its change is found on the parts and UniHub's on the whole name.
        let phoneName = phone.name.forPhone()
        let name: (Name, Name)
        if server.name != serverBase.name {
            name = (server.name.forPhone(), server.name)
        } else if phoneName != phoneBase.name.forPhone() {
            var parts = phoneName
            parts.display = ""
            name = (phoneName, parts)
        } else {
            name = (phoneName, server.name)
        }
        var onPhone = ContactCard(), onServer = ContactCard()
        (onPhone.name, onServer.name) = name
        (onPhone.organization, onServer.organization) = field(phone.organization, phoneBase.organization, server.organization, serverBase.organization)
        (onPhone.department, onServer.department) = field(phone.department, phoneBase.department, server.department, serverBase.department)
        (onPhone.title, onServer.title) = field(phone.title, phoneBase.title, server.title, serverBase.title)
        (onPhone.birthday, onServer.birthday) = field(phone.birthday, phoneBase.birthday, server.birthday, serverBase.birthday)
        (onPhone.anniversary, onServer.anniversary) = field(phone.anniversary, phoneBase.anniversary, server.anniversary, serverBase.anniversary)
        (onPhone.favorite, onServer.favorite) = field(phone.favorite, phoneBase.favorite, server.favorite, serverBase.favorite)
        for kind in ValueKind.allCases {
            (onPhone[kind], onServer[kind]) = mergeList(kind, phone[kind], phoneBase[kind], server[kind], serverBase[kind])
        }
        return MergedContact(phone: onPhone.forPhone(), server: onServer)
    }

    private static func mergeList(_ kind: ValueKind, _ phone: [Value], _ phoneBase: [Value], _ server: [Value], _ serverBase: [Value]) -> ([Value], [Value]) {
        func byKey(_ list: [Value]) -> [String: Value] { Dictionary(list.map { (kind.key($0.value), $0) }, uniquingKeysWith: { first, _ in first }) }
        let phoneWas = byKey(phoneBase), serverWas = byKey(serverBase), phoneNow = byKey(phone), serverNow = byKey(server)
        // Removed on that side since the last sync. When the states disagree (one side added what the other removed),
        // the value is kept on both.
        func removedOnPhone(_ k: String) -> Bool { phoneWas[k] != nil && phoneNow[k] == nil }
        func removedOnServer(_ k: String) -> Bool { serverWas[k] != nil && serverNow[k] == nil }
        func relabelled(_ now: [String: Value], _ was: [String: Value], _ k: String) -> Bool {
            guard let value = now[k], let before = was[k] else { return false }
            return before.labelling != value.labelling
        }
        func bothAdded(_ k: String) -> Bool { phoneWas[k] == nil && serverWas[k] == nil && phoneNow[k] != nil && serverNow[k] != nil }
        // A value both sides added takes UniHub's label, unless UniHub has none.
        func agreed(_ k: String) -> Value { serverNow[k]!.label.isEmpty ? phoneNow[k]! : serverNow[k]! }
        func relabel(_ value: Value, from: Value) -> Value {
            var copy = value
            (copy.label, copy.custom, copy.preferred) = (from.label, from.custom, from.preferred)
            return copy
        }

        var onPhone: [Value] = [], onPhoneKeys = Set<String>()
        for value in phone {
            let k = kind.key(value.value)
            if removedOnServer(k) && phoneWas[k] != nil { continue }
            onPhoneKeys.insert(k)
            if bothAdded(k) { onPhone.append(relabel(value, from: agreed(k))) }
            else if relabelled(serverNow, serverWas, k) { onPhone.append(relabel(value, from: serverNow[k]!)) }
            else { onPhone.append(value) }
        }
        for value in server {
            let k = kind.key(value.value)
            if serverWas[k] == nil && onPhoneKeys.insert(k).inserted {
                var copy = value
                copy.id = nil
                onPhone.append(copy)
            }
        }

        var onServer: [Value] = [], onServerKeys = Set<String>()
        for value in server {
            let k = kind.key(value.value)
            if removedOnPhone(k) && serverWas[k] != nil { continue }
            onServerKeys.insert(k)
            if bothAdded(k) { onServer.append(relabel(value, from: agreed(k))) }
            else if relabelled(phoneNow, phoneWas, k) && !relabelled(serverNow, serverWas, k) { onServer.append(relabel(value, from: phoneNow[k]!)) }
            else { onServer.append(value) }
        }
        for value in phone {
            let k = kind.key(value.value)
            if phoneWas[k] == nil && onServerKeys.insert(k).inserted {
                var copy = value
                copy.id = nil
                onServer.append(copy)
            }
        }
        return (onPhone, onServer)
    }
}
