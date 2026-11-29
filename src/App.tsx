// Placeholder page until the patient chat arrives in Phase 3.
export default function App() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4 text-slate-800">
      <p className="w-fit rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-900">
        Demo, fictional clinic · عيادة تجريبية وهمية
      </p>
      <h1 className="text-2xl font-semibold">Seaside Demo Clinic, Jeddah</h1>
      <p dir="rtl" className="text-xl">
        عيادة الساحل التجريبية، جدة
      </p>
      <p className="text-slate-600">
        An AI receptionist that books appointments in a hospital system over FHIR R4. The chat arrives in Phase 3.
      </p>
    </main>
  );
}
