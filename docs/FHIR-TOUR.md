# A tour of the demo clinic in FHIR

This walks through every FHIR resource the receptionist uses, with the PowerShell requests to look at each one in HAPI FHIR. Everything here is fictional demo data from [seed/](../seed/).

**Before you start:** open Docker Desktop and wait for "Engine running", then:

```powershell
npm run hapi:up
```

That starts HAPI FHIR, waits until it answers (about 25 seconds), and loads the clinic for the 14 days from today. HAPI keeps its data in memory, so `npm run hapi:down` throws everything away and `npm run hapi:reset` reloads a clean clinic.

Every request below uses this base URL:

```powershell
$base = "http://localhost:8080/fhir"
```

You can also open any of these URLs in a browser. To see the raw JSON in PowerShell, add `| ConvertTo-Json -Depth 10` to a request. Windows PowerShell 5.1 may print Arabic text as question marks; the data itself is fine, and the browser shows it correctly.

## The server describes itself: CapabilityStatement

```powershell
Invoke-RestMethod "$base/metadata" | Select-Object fhirVersion, @{ n = "server"; e = { $_.software.name + " " + $_.software.version } }
```

`GET /metadata` returns the server's **CapabilityStatement**: which resource types, interactions and search parameters it supports. HAPI supports nearly all of FHIR R4. The Demo HIS (Phase 4) will list only the small part we implement. Our scripts wait for this request to return 200 before doing anything else.

## The clinic: Organization and Location

```powershell
Invoke-RestMethod "$base/Organization/family-clinic"
Invoke-RestMethod "$base/Location/family-clinic-jeddah"
```

An **Organization** is the legal body (the clinic). A **Location** is a physical place, here its (fictional) building, and points back at the Organization with `managingOrganization`. Both carry their Arabic name in `_name` (see "Arabic names" below).

## Departments: HealthcareService

```powershell
(Invoke-RestMethod "$base/HealthcareService").entry.resource | Select-Object id, name
```

A **HealthcareService** is a service the clinic offers. We use one per department. Two kinds of code describe it:

- `type`: our own department code, from our local code system `https://clinic.jadalhaq.com/fhir/CodeSystem/departments` (`dermatology`, `pediatrics`...).
- `specialty`: the standard SNOMED CT "practice setting" code that FHIR recommends, for example `394582007` Dermatology. These were checked against the [official value set](https://hl7.org/fhir/R4/valueset-c80-practice-codes.html). That list has no plain pediatrics code, so Pediatrics carries only our local code. We never make one up.

## Doctors: Practitioner and PractitionerRole

```powershell
# Every female doctor
(Invoke-RestMethod "$base/Practitioner?gender=female").entry.resource | ForEach-Object { $_.name[0].text }

# Doctors who speak Urdu (a language is a code from the BCP-47 system)
(Invoke-RestMethod "$base/Practitioner?communication=urn:ietf:bcp:47|ur").entry.resource | ForEach-Object { $_.name[0].text }

# The dermatology department's doctors, with their Practitioner records in the same answer
$result = Invoke-RestMethod "$base/PractitionerRole?service=HealthcareService/dermatology&_include=PractitionerRole:practitioner"
$result.entry.resource | Select-Object resourceType, id
```

FHIR splits a doctor in two:

- **Practitioner** is the person: name, gender, and languages in `communication`. The same person could work for several organizations.
- **PractitionerRole** is the person in a job: which Practitioner, at which Organization and Location, in which department (`healthcareService`), with which `specialty`, and when (`availableTime`, for example Saturday to Wednesday 08:00 to 13:00).

The last request shows **`_include`**: "also send me the resources these results point at". One request returns both the roles and the Practitioners they reference, instead of one request per doctor.

## Calendars: Schedule and Slot

```powershell
# Dr. Layla Al-Harbi's free slots tomorrow (the + of the time zone is written %2B in a URL)
$tomorrow = (Get-Date).AddDays(1).ToString("yyyy-MM-dd")
$dayAfter = (Get-Date).AddDays(2).ToString("yyyy-MM-dd")
$slots = Invoke-RestMethod "$base/Slot?schedule=Schedule/sched-dr-derm-1&status=free&start=ge${tomorrow}T00:00:00%2B03:00&start=lt${dayAfter}T00:00:00%2B03:00&_sort=start"
"$($slots.total) free: " + (($slots.entry.resource | ForEach-Object { $_.start.Substring(11, 5) }) -join ", ")
```

A **Schedule** is one doctor's calendar. Its `actor` is the doctor's PractitionerRole. A **Slot** is one bookable time box in a Schedule, with a `start`, an `end` and a `status`, `free` or `busy`. The seed creates one Slot per appointment length (15 minutes for GP, 20 for most departments, 30 for dentistry) inside each doctor's shifts, for 14 days, skipping Fridays.

The search shows two FHIR search features:

- **Date prefixes:** `ge` means on or after, `lt` means before, so `start=ge…&start=lt…` is a time window.
- **Time zones:** times carry the Riyadh offset `+03:00`. The server compares moments, not text: `16:40+03:00` and `13:40Z` are the same instant. In a URL the `+` must be written `%2B`. HAPI happens to forgive a bare `+` (see [test/hapi/hapi-probes.test.ts](../test/hapi/hapi-probes.test.ts)), but other servers needn't, so our code always encodes it.

Dr. Layla Al-Harbi is the demo's "nearly full this week" doctor, so she has only a few free slots in the first seven days.

## Patients: Patient

```powershell
Invoke-RestMethod "$base/Patient?phone=%2B966500000123" | ForEach-Object { $_.entry.resource } | Select-Object id, @{ n = "name"; e = { $_.name[0].text } }
```

A **Patient** has a name and contact details in `telecom`. `Patient?phone=` searches the phone numbers, written in international form. The receptionist will reuse a Patient only when the name matches too, and never overwrites one (docs/PLAN.md, decision 15). Real hospitals identify patients by medical record number or national ID with verification; this demo collects neither.

## Bookings: Appointment

```powershell
$found = Invoke-RestMethod "$base/Appointment?identifier=https://clinic.jadalhaq.com/fhir/sid/appointment-reference|DFC-K7PX&_include=Appointment:patient"
$found.entry.resource | Select-Object resourceType, id, status, start
```

An **Appointment** is the booking. It points at its `slot`. It lists its `participant`s: the Patient, the Practitioner and the Location, each with a participation status. It carries the visit reason as free text in `reasonCode[0].text`.

Our reference `DFC-K7PX` is an **identifier**, not the `id`. The `id` is the server's own key and can differ from server to server. The identifier is a business number that means the same everywhere: a `system` (who issues it, here our receptionist) plus a `value`. Searching `identifier=system|value` finds it.

The seed always includes a few appointments with fixed references, used by the evals and docs: `DFC-K7PX` (Sara Al-Mutairi, `+966500000123`, dermatology), `DFC-M4QR` (عمر حسن, `+966500000456`, GP), and `DFC-W9TB` with `DFC-H3NF` (فاطمة الشهري, `+966500000789`, who already has the 2 future appointments the demo allows).

**Creating an Appointment does not make its Slot busy.** In FHIR that is the client's job. That's why booking is a transaction (next section).

## Versions, ETag and If-Match

```powershell
$response = Invoke-WebRequest "$base/Slot/$($slots.entry[0].resource.id)" -UseBasicParsing
$response.Headers.ETag    # W/"1": version 1
```

Every change to a resource creates a new version, in `meta.versionId` and in the **ETag** header. An update can send **`If-Match: W/"1"`**, which means "apply this only if the resource is still at version 1". If someone else changed it first, HAPI refuses with **409 Conflict**. This is how the receptionist avoids double bookings.

## Several writes as one: transaction Bundles

A **Bundle** is an envelope of resources. A search returns a `searchset` Bundle (a page of results). A `transaction` Bundle is a list of writes that the server performs all together or not at all, like a database transaction. Our booking is one transaction:

```json
{
  "resourceType": "Bundle",
  "type": "transaction",
  "entry": [
    { "resource": { "resourceType": "Appointment", "...": "..." }, "request": { "method": "POST", "url": "Appointment" } },
    { "resource": { "resourceType": "Slot", "status": "busy", "...": "..." }, "request": { "method": "PUT", "url": "Slot/slot-dr-derm-1-20261130-1040", "ifMatch": "W/\"1\"" } }
  ]
}
```

If another booking took the slot first, its version is no longer 1. The whole transaction is refused (409), and the Appointment is not created either. [test/hapi/hapi-probes.test.ts](../test/hapi/hapi-probes.test.ts) proves this against HAPI. The seed itself is loaded the same way, as 13 transactions of PUTs (`npm run hapi:seed`).

## Arabic names: the translation extension

```powershell
(Invoke-RestMethod "$base/HealthcareService/dermatology")._name.extension | ConvertTo-Json -Depth 5
```

FHIR has no field for "the Arabic name". The standard way to add one is an **extension**: extra data identified by a URL. Here it is the core [translation extension](https://hl7.org/fhir/R4/extension-translation.html). On a text field, extensions go in a sibling property with an underscore: `name` holds "Dermatology", and `_name` holds the extension with `lang: ar` and `content: الجلدية`. Doctors' Arabic names sit the same way in `name[0]._text`. HAPI stores and returns it unchanged (proven by the probe tests).
