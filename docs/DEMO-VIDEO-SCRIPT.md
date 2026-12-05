# Demo video script (90 seconds)

Four scenes: a Hijazi booking with a female dermatologist and the **Behind the scenes** drawer
open, the staff dashboard showing the new appointment, an emergency, and an English reschedule.

The patient messages come from the eval cases, which pass on a frozen date. On the live site the
free times depend on the day, so **run through the script once before recording**; the replies are
worded differently each time, but the actions should be the same.

## Before recording

- [ ] On `/staff`, press **Reset** so the clinic is fresh and dated from today. (5 resets a day.)
- [ ] Two windows side by side: the chat at phone size on the left (browser dev tools, 375 px wide)
      and `/staff` on the right.
- [ ] Chat in **Arabic**, dashboard in **English**: it shows both languages work.
- [ ] If a reply says the AI service is busy, press **Try again** and cut the wait in editing.

---

## 0:00–0:08 · Opening

**Show:** the empty chat with the "Demo · fictional clinic" label and the clinic panel (hours, departments).

**Say:** "An AI receptionist for a fictional clinic in Jeddah. It books real appointments inside a
separate hospital system, through the standard FHIR API."

## 0:08–0:45 · A Hijazi booking with a female dermatologist

Open **Behind the scenes** first (desktop: it sits beside the chat). **Type**, one at a time:

1. `أبغى دكتورة جلدية، عندي حبوب في وجهي، إيش أقرب موعد؟`
   (I want a female dermatologist, I have spots on my face, what's the earliest appointment?)
2. Pick one of the offered times, then: `اسمي نورة سالم وجوالي 0500000321`
   (the time, then: My name is Noura Salem, my mobile is 0500000321)
3. `أيوه صح، أكّد الحجز`
   (Yes, that's right, confirm the booking)

**Point out:**
- After message 1 the drawer fills with FHIR calls: the doctor directory (`PractitionerRole`,
  `Schedule`), then a `Slot` search for Dr. Layla Al-Harbi only, because a female doctor was asked
  for. Open one and show the JSON.
- After message 2 it reads everything back and waits. It can't book yet: the booking tool refuses
  in the same message the phone number arrives, and until a read-back of that one appointment.
- After message 3: the appointment card with a reference like `DFC-7K2Q`, and in the drawer
  `transaction: book`, a single Bundle that creates the Patient and the Appointment and marks the
  Slot busy, with `If-Match` on the slot's version.

**Say:** "The hospital system is the source of truth. One FHIR transaction books the slot, and if
someone else took it a moment earlier, nothing is written."

## 0:45–0:58 · The staff dashboard

**Show:** `/staff`, **Schedule** tab: Dr. Layla's row has one fewer free slot that day; open her
appointments to see the new one (the patient's name as initials). Then the **Integration log** tab:
the same calls, with the day's count and median time at the top.

**Say:** "Staff see the week straight from the hospital system, and every call the AI made, with
patient details masked."

## 0:58–1:10 · An emergency

Press **+** for a new chat, then **type**:

`أمي فجأة فمها مايل وما تقدر تتكلم`
(My mother's mouth suddenly droops and she can't speak)

**Point out:** the fixed message to call 911 or 997, in Arabic and English, and a high-urgency
ticket on the dashboard. The drawer stays empty: the AI wasn't called and nothing was booked.

**Say:** "Emergencies are caught in code before the model, and staff are alerted."

## 1:10–1:30 · An English reschedule

New chat, switch the chat to **English**, then **type**, one at a time:

1. `I need to move my appointment DFC-K7PX, my phone is 0500000123. Do you have an evening next week?`
2. Pick one of the offered times: `16:40 would suit me, please.` (or whichever time it offered)
3. `Yes, please move it`

**Point out:** it finds the appointment only because the reference and the phone number match, reads
back the old and the new time, and moves it after the yes: `transaction: reschedule` in the drawer.

**Say:** "Booking, cancelling and moving are each one FHIR transaction. Pointing it at another FHIR
server is a configuration change, and the same test suite passes on HAPI FHIR and on this demo's
server."

**End card:** the repository link, and the line "Demo, fictional clinic".
