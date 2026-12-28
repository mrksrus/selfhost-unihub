import Contacts
import CryptoKit
import Foundation

/// The iPhone's contact cards in UniHub's terms. iOS's own labels are UniHub's where both have one; any other label
/// is a custom label on the phone ("Work mobile") that reads back as UniHub's label. Messaging addresses are IMPP
/// addresses (`xmpp:`, `skype:`, the service's name otherwise). Every card UniHub writes carries a marker, a web
/// address `unihub://contact/<scope>/<key>`, which tells it apart from the person's own cards.
enum ContactPhone {
    static let markerPrefix = "unihub://contact/"
    private static let markerLabel = "UniHub"

    /// What a sync reads of a card. Never the note: it needs an entitlement, and notes stay in UniHub.
    static let fetchKeys: [CNKeyDescriptor] = [
        CNContactIdentifierKey, CNContactNamePrefixKey, CNContactGivenNameKey, CNContactMiddleNameKey, CNContactFamilyNameKey,
        CNContactNameSuffixKey, CNContactNicknameKey, CNContactOrganizationNameKey, CNContactDepartmentNameKey, CNContactJobTitleKey,
        CNContactBirthdayKey, CNContactDatesKey, CNContactPhoneNumbersKey, CNContactEmailAddressesKey, CNContactPostalAddressesKey,
        CNContactUrlAddressesKey, CNContactInstantMessageAddressesKey, CNContactRelationsKey,
        // UniHub never writes these (see `holdsOwn`).
        CNContactPreviousFamilyNameKey, CNContactPhoneticGivenNameKey, CNContactPhoneticMiddleNameKey, CNContactPhoneticFamilyNameKey,
        CNContactPhoneticOrganizationNameKey, CNContactNonGregorianBirthdayKey, CNContactSocialProfilesKey, CNContactImageDataAvailableKey,
    ] as [CNKeyDescriptor]

    static func marker(scope: String, key: String) -> String { markerPrefix + scope + "/" + key }

    /// The keys this scope's markers on a card name ("<id>" or "<book>/<id>").
    static func keys(_ contact: CNContact, scope: String) -> [String] {
        let prefix = markerPrefix + scope + "/"
        return contact.urlAddresses.map { $0.value as String }.filter { $0.hasPrefix(prefix) }.map { String($0.dropFirst(prefix.count)) }
    }

    /// Whether UniHub wrote the card, for whichever server or person.
    static func isMarked(_ contact: CNContact) -> Bool {
        contact.urlAddresses.contains { ($0.value as String).hasPrefix(markerPrefix) }
    }

    /// Whether a card UniHub wrote also holds something it did not write: iOS's Merge puts the person's own card of the
    /// same contact into it and keeps the marker. `links` are what UniHub last wrote; without one, only the fields it
    /// never writes tell. A note does not show here (it needs an entitlement).
    static func holdsOwn(_ contact: CNContact, _ links: [ContactsSync.ContactLink]) -> Bool {
        let phonetic = [contact.phoneticGivenName, contact.phoneticMiddleName, contact.phoneticFamilyName, contact.phoneticOrganizationName]
        if !contact.previousFamilyName.isEmpty || phonetic.contains(where: { !$0.isEmpty }) { return true }
        if contact.nonGregorianBirthday != nil || !contact.socialProfiles.isEmpty { return true }
        if contact.dates.contains(where: { $0.label != CNLabelDateAnniversary }) { return true }
        guard !links.isEmpty else { return false }
        if contact.imageDataAvailable && links.allSatisfy({ $0.phonePhoto.isEmpty && $0.photoComing != true }) { return true }
        return card(contact).holdsMore(than: links.map(\.phone))
    }

    /// The person's own card from now on.
    static func unmark(_ contact: CNMutableContact) {
        contact.urlAddresses = contact.urlAddresses.filter { !($0.value as String).hasPrefix(markerPrefix) }
    }

    /// The picture's identity: a hash of what the phone holds, '' for none.
    static func photoIdentity(_ data: Data?) -> String {
        guard let data, !data.isEmpty else { return "" }
        return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    // MARK: Reading

    static func card(_ contact: CNContact) -> ContactCard {
        func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
        var card = ContactCard()
        card.prefix = trimmed(contact.namePrefix)
        card.given = trimmed(contact.givenName)
        card.middle = trimmed(contact.middleName)
        card.family = trimmed(contact.familyName)
        card.suffix = trimmed(contact.nameSuffix)
        card.organization = trimmed(contact.organizationName)
        card.department = trimmed(contact.departmentName)
        card.title = trimmed(contact.jobTitle)
        card.birthday = contact.birthday.flatMap(date)
        card.anniversary = contact.dates.first { $0.label == CNLabelDateAnniversary }.flatMap { date($0.value as DateComponents) }
        card.phones = contact.phoneNumbers.compactMap { value(.phone, $0.label, $0.value.stringValue) }
        card.emails = contact.emailAddresses.compactMap { value(.email, $0.label, $0.value as String) }
        card.urls = contact.urlAddresses.filter { !($0.value as String).hasPrefix(markerPrefix) }.compactMap { value(.url, $0.label, $0.value as String) }
        card.impp = contact.instantMessageAddresses.compactMap { value(.impp, $0.label, impp($0.value)) }
        card.related = contact.contactRelations.compactMap { value(.related, $0.label, $0.value.name) }
        card.addresses = contact.postalAddresses.compactMap { labelled in
            let postal = labelled.value
            let parts = Address(street: trimmed(postal.street), locality: trimmed(postal.city), region: trimmed(postal.state),
                                postalCode: trimmed(postal.postalCode), country: trimmed(postal.country))
            guard !parts.isEmpty else { return nil }
            var entry = value(.address, labelled.label, parts.formatted())
            entry?.address = parts
            return entry
        }
        card.nicknames = trimmed(contact.nickname).isEmpty ? [] : [Value(trimmed(contact.nickname))]
        return card
    }

    private static func value(_ kind: ValueKind, _ raw: String?, _ text: String) -> Value? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        let (label, custom) = label(raw, kind)
        return Value(text, label, custom: custom)
    }

    private static func date(_ components: DateComponents) -> PartialDate? {
        guard let month = components.month, let day = components.day else { return nil }
        let year = components.year.flatMap { $0 == NSDateComponentUndefined ? nil : $0 }
        return PartialDate.of(year, month, day)
    }

    private static func components(_ date: PartialDate) -> DateComponents {
        DateComponents(calendar: Calendar(identifier: .gregorian), year: date.year, month: date.month, day: date.day)
    }

    // MARK: Labels

    private static func native(_ kind: ValueKind) -> [String: String] {
        let common = ["home": CNLabelHome, "work": CNLabelWork, "other": CNLabelOther]
        switch kind {
        case .phone:
            return common.merging(["mobile": CNLabelPhoneNumberMobile, "main": CNLabelPhoneNumberMain, "home_fax": CNLabelPhoneNumberHomeFax,
                                   "work_fax": CNLabelPhoneNumberWorkFax, "other_fax": CNLabelPhoneNumberOtherFax, "pager": CNLabelPhoneNumberPager]) { a, _ in a }
        case .email, .address, .impp:
            return common
        case .url:
            return common.merging(["homepage": CNLabelURLAddressHomePage]) { a, _ in a }
        case .related:
            return ["assistant": CNLabelContactRelationAssistant, "brother": CNLabelContactRelationBrother, "child": CNLabelContactRelationChild,
                    "father": CNLabelContactRelationFather, "friend": CNLabelContactRelationFriend, "manager": CNLabelContactRelationManager,
                    "mother": CNLabelContactRelationMother, "parent": CNLabelContactRelationParent, "partner": CNLabelContactRelationPartner,
                    "sister": CNLabelContactRelationSister, "spouse": CNLabelContactRelationSpouse]
        case .nickname:
            return [:]
        }
    }

    /// A label as UniHub names it: iOS's own, a custom label that names one of UniHub's ("Work mobile"), else custom.
    static func label(_ raw: String?, _ kind: ValueKind) -> (String, String) {
        guard let raw, !raw.isEmpty else { return ("", "") }
        if let known = native(kind).first(where: { $0.value == raw })?.key { return (known, "") }
        // iOS writes its other labels as "_$!<School>!$_".
        let text = raw.hasPrefix("_$!<") && raw.hasSuffix(">!$_") ? String(raw.dropFirst(4).dropLast(4)) : raw
        let named = text.lowercased().replacingOccurrences(of: "[\\s-]+", with: "_", options: .regularExpression)
        if !named.isEmpty, named != "custom", kind.labels.contains(named) { return (named, "") }
        return ("custom", text)
    }

    static func phoneLabel(_ value: Value, _ kind: ValueKind) -> String? {
        switch value.label {
        case "": return nil
        case "custom": return value.custom
        default:
            if let native = native(kind)[value.label] { return native }
            let words = value.label.replacingOccurrences(of: "_", with: " ")
            return words.prefix(1).uppercased() + words.dropFirst()
        }
    }

    // MARK: Messaging addresses

    private static let services = [
        CNInstantMessageServiceAIM: "aim", CNInstantMessageServiceJabber: "xmpp", CNInstantMessageServiceMSN: "msnim",
        CNInstantMessageServiceYahoo: "ymsgr", CNInstantMessageServiceSkype: "skype", CNInstantMessageServiceQQ: "qq",
        CNInstantMessageServiceGoogleTalk: "gtalk", CNInstantMessageServiceICQ: "icq",
    ]

    private static func impp(_ address: CNInstantMessageAddress) -> String {
        let service = address.service.trimmingCharacters(in: .whitespaces)
        let scheme = services[service] ?? service.lowercased().replacingOccurrences(of: "[^a-z0-9+.-]", with: "", options: .regularExpression)
        return scheme.isEmpty ? address.username : scheme + ":" + address.username
    }

    private static func impp(_ value: String) -> CNInstantMessageAddress {
        guard let colon = value.firstIndex(of: ":"), value.startIndex != colon,
              value[..<colon].allSatisfy({ $0.isLetter || $0.isNumber || "+.-".contains($0) }) else {
            return CNInstantMessageAddress(username: value, service: "")
        }
        let scheme = value[..<colon].lowercased()
        return CNInstantMessageAddress(username: String(value[value.index(after: colon)...]), service: services.first { $0.value == scheme }?.key ?? scheme)
    }

    // MARK: Writing

    /// Writes `card` (as forPhone() made it) and the marker onto `contact`. A value the phone already holds keeps its
    /// entry, so what only the phone has on it (an address's district, say) stays. Other dates stay too.
    static func write(_ card: ContactCard, marker: String, to contact: CNMutableContact) {
        contact.namePrefix = card.prefix
        contact.givenName = card.given
        contact.middleName = card.middle
        contact.familyName = card.family
        contact.nameSuffix = card.suffix
        contact.nickname = card.nicknames.first?.value ?? ""
        contact.organizationName = card.organization
        contact.departmentName = card.department
        contact.jobTitle = card.title
        contact.birthday = card.birthday.map(components)
        contact.dates = contact.dates.filter { $0.label != CNLabelDateAnniversary } +
            (card.anniversary.map { [CNLabeledValue(label: CNLabelDateAnniversary, value: components($0) as NSDateComponents)] } ?? [])
        contact.phoneNumbers = merged(contact.phoneNumbers, card.phones, .phone, read: { value(.phone, $0.label, $0.value.stringValue) },
                                      make: { CNPhoneNumber(stringValue: $0.value) })
        contact.emailAddresses = merged(contact.emailAddresses, card.emails, .email, read: { value(.email, $0.label, $0.value as String) },
                                        make: { $0.value as NSString })
        let urls = contact.urlAddresses.filter { !($0.value as String).hasPrefix(markerPrefix) }
        contact.urlAddresses = merged(urls, card.urls, .url, read: { value(.url, $0.label, $0.value as String) }, make: { $0.value as NSString }) +
            [CNLabeledValue(label: markerLabel, value: marker as NSString)]
        contact.instantMessageAddresses = merged(contact.instantMessageAddresses, card.impp, .impp, read: { value(.impp, $0.label, impp($0.value)) },
                                                 make: { impp($0.value) })
        contact.contactRelations = merged(contact.contactRelations, card.related, .related, read: { value(.related, $0.label, $0.value.name) },
                                          make: { CNContactRelation(name: $0.value) })
        contact.postalAddresses = merged(contact.postalAddresses, card.addresses, .address, read: { labelled in
            let postal = labelled.value
            let parts = Address(street: postal.street, locality: postal.city, region: postal.state, postalCode: postal.postalCode, country: postal.country)
            return value(.address, labelled.label, parts.formatted())
        }, make: { value in
            let postal = CNMutablePostalAddress()
            let parts = value.address ?? Address(street: value.value)
            postal.street = parts.street
            postal.city = parts.locality
            postal.state = parts.region
            postal.postalCode = parts.postalCode
            postal.country = parts.country
            return postal as CNPostalAddress
        })
    }

    /// Only the marker: a card the person made in the UniHub group, now linked to the contact UniHub made of it.
    static func mark(_ contact: CNMutableContact, _ marker: String) {
        contact.urlAddresses = contact.urlAddresses.filter { ($0.value as String) != marker } + [CNLabeledValue(label: markerLabel, value: marker as NSString)]
    }

    private static func merged<T>(_ existing: [CNLabeledValue<T>], _ target: [Value], _ kind: ValueKind,
                                  read: (CNLabeledValue<T>) -> Value?, make: (Value) -> T) -> [CNLabeledValue<T>] {
        var pool = existing.map { ($0, read($0)) }
        return target.map { wanted in
            if let index = pool.firstIndex(where: { _, held in
                held.map { kind.key($0.value) == kind.key(wanted.value) && $0.label == wanted.label && $0.custom == wanted.custom } ?? false
            }) {
                return pool.remove(at: index).0
            }
            return CNLabeledValue(label: phoneLabel(wanted, kind), value: make(wanted))
        }
    }
}
