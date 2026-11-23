"use client";

// Phase 12 consultation workspace: shows the CURRENT chamber patient
// (when one exists) and the doctor`s draft visit form. Rendered behind
// the verified-doctor portal guard. Data plane is injected via
// `visitsDeps` so unit tests can mock fetch without touching the real
// apiClient.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useUnsavedChanges } from "@/components/ui/use-unsaved-changes";
import { MedicalHistoryTimeline } from "@/components/medical-records/medical-history-timeline";
import { DiagnosticRequestPanel } from "@/components/diagnostics/diagnostic-request-panel";
import { PatientDiagnosticReports } from "@/components/diagnostics/patient-diagnostic-reports";
import { EmergencyProfileContext } from "@/components/emergency/emergency-profile";

import { EmptyState, ErrorState, LoadingState } from "@/components/ui/async-state";
import {
  PrescriptionPanel,
  type PrescriptionDeps,
} from "@/components/prescriptions/prescription-panel";
import type { AppointmentFinishResponse } from "@/lib/appointments/types";
import type { MedicalHistoryLoadAction } from "@/lib/medical-records/types";
import { careDate } from "@/lib/care-date";
import { formatCitizenDate } from "@/lib/citizen/presentation";
import {
  badgeClassForVisit,
  describeVisitStatus,
  isFinalized,
  type DoctorCurrentPatientView,
  type VisitDraftView,
} from "@/lib/visits/types";

export type VisitsDeps = {
  loadCurrentPatient: () => Promise<DoctorCurrentPatientView | null>;
  startVisitForCurrent: (queue_id: string) => Promise<VisitDraftView>;
  finishAppointment: (
    appointment_id: string,
  ) => Promise<AppointmentFinishResponse>;
};

type CurrentPatientState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; current: DoctorCurrentPatientView | null };

type ActionKey = "start" | "finish";

export function ConsultationWorkspace({
  visitsDeps,
  prescriptionDeps,
  historyLoadAction,
}: {
  visitsDeps: VisitsDeps;
  prescriptionDeps?: PrescriptionDeps;
  historyLoadAction?: MedicalHistoryLoadAction;
}) {
  const [state, setState] = useState<CurrentPatientState>({ kind: "idle" });
  const [pending, setPending] = useState<ActionKey | null>(null);
  const [version, setVersion] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [finishNotice, setFinishNotice] = useState<string | null>(null);
  const [prescriptionState, setPrescriptionState] = useState({ dirty: false, saving: false });
  const [diagnosticState, setDiagnosticState] = useState({ dirty: false, saving: false });
  const unsafeToFinish = prescriptionState.dirty || prescriptionState.saving || diagnosticState.dirty || diagnosticState.saving;
  useUnsavedChanges(pending !== null);

  const refresh = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const current = await visitsDeps.loadCurrentPatient();
      setState({ kind: "ready", current });
    } catch (reason) {
      setState({
        kind: "error",
        message:
          reason instanceof Error
            ? reason.message
            : "Unable to load consultation workspace",
      });
    }
  }, [visitsDeps]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh, version]);

  const current = state.kind === "ready" ? state.current : null;
  const visit = current?.visit ?? null;
  const finalized = isFinalized(visit);

  const onStart = useCallback(async () => {
    if (!current) return;
    setPending("start");
    setActionError(null);
    setFinishNotice(null);
    try {
      const next = await visitsDeps.startVisitForCurrent(current.queue_id);
      setState({
        kind: "ready",
        current: { ...current, visit: next },
      });
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : "Unable to start visit",
      );
    } finally {
      setPending(null);
    }
  }, [current, visitsDeps]);

  const onFinish = useCallback(async () => {
    if (!current || !visit || finalized || unsafeToFinish || pending !== null) return;
    setPending("finish");
    setActionError(null);
    setFinishNotice(null);
    let completed = false;
    try {
      const result = await visitsDeps.finishAppointment(
        current.appointment_id,
      );
      completed = true;
      setState({ kind: "loading" });
      const next = await visitsDeps.loadCurrentPatient();
      setPrescriptionState({ dirty: false, saving: false });
      setDiagnosticState({ dirty: false, saving: false });
      setState({ kind: "ready", current: next });
      setFinishNotice(
        result.next_current
          ? `Appointment completed. Serial #${result.next_current.serial_number} is now with the doctor.`
          : "Appointment completed. No patients are waiting.",
      );
    } catch (reason) {
      if (completed) {
        setState({ kind: "error", message: "The appointment was completed, but the next patient could not be loaded. Refresh the workspace to continue safely." });
      }
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Unable to finish appointment",
      );
    } finally {
      setPending(null);
    }
  }, [current, finalized, visit, visitsDeps, unsafeToFinish, pending]);

  const patientName = useMemo(() => {
    if (!current) return null;
    return current.patient.full_name;
  }, [current]);

  if (state.kind === "loading" || state.kind === "idle") {
    return (
      <LoadingState
        label="Loading consultation workspace"
        description="Fetching the current chamber patient."
      />
    );
  }
  if (state.kind === "error") {
    return (
      <ErrorState
        title="Consultation workspace unavailable"
        message={state.message}
        onAction={() => setVersion((value) => value + 1)}
      />
    );
  }
  if (!current) {
    return (
      <div className="space-y-4">
        {finishNotice ? (
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"
          >
            {finishNotice}
          </p>
        ) : null}
        <EmptyState
          title="No active patient"
          message="Call the next patient from the chamber queue to begin a consultation."
          action={<Link className="inline-flex min-h-11 items-center rounded-xl bg-sky-700 px-5 font-bold text-white" href="/professional/chamber">Open chamber queue</Link>}
        />
      </div>
    );
  }

  return (
    <section className="hl-card p-6 sm:p-8">
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-sky-700">
            Consultation · {current.facility_name}
          </p>
          <h2 className="mt-2 text-2xl font-bold text-slate-950">
            Serial #{current.serial_number} · {patientName}
          </h2>
          <p className="mt-2 text-sm font-semibold text-slate-700">
            Encounter date: <time dateTime={current.appointment_date}>{formatCitizenDate(current.appointment_date)}</time> · Bangladesh time
          </p>
          <p className="mt-2 text-sm text-slate-600">
            {visit
              ? `Visit started · ${describeVisitStatus(visit.status)}`
              : "No draft visit yet for this serial."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {visit ? (
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${badgeClassForVisit(visit.status)}`}
            >
              {describeVisitStatus(visit.status)}
            </span>
          ) : (
            <button
              type="button"
              onClick={onStart}
              disabled={pending !== null}
              className="inline-flex min-h-11 items-center rounded-xl bg-sky-700 px-5 text-sm font-bold text-white disabled:opacity-60"
            >
              {pending === "start" ? "Starting…" : "Open consultation"}
            </button>
          )}
        </div>
      </header>

      {current.appointment_date < careDate() ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="status">
          <p className="font-bold">Resuming an older open encounter</p>
          <p className="mt-1">This patient belongs to the chamber session on {formatCitizenDate(current.appointment_date)}, not today&apos;s queue. Review this open encounter before continuing; it has not been automatically closed or finalized.</p>
          <Link className="mt-2 inline-flex min-h-11 items-center font-bold underline underline-offset-4" href="/professional/chamber">Review chamber queue</Link>
        </div>
      ) : current.appointment_date > careDate() ? (
        <p className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950" role="status">This open encounter is dated {formatCitizenDate(current.appointment_date)}, not today. Review its chamber session before continuing.</p>
      ) : null}

      {actionError ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {actionError}
        </p>
      ) : null}

      {finishNotice ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"
        >
          {finishNotice}
        </p>
      ) : null}

      <div className="mt-4"><EmergencyProfileContext key={`${current.citizen_id}-${current.queue_id}`} citizenId={current.citizen_id} /></div>
      {visit ? <nav aria-label="Consultation sections" className="mt-3 flex flex-wrap gap-x-5 text-sm font-semibold underline underline-offset-4">
        <a className="py-2" href="#consultation-editor">Clinical record</a>
        <a className="py-2" href="#consultation-reports">Reports and history</a>
        {!finalized ? <a className="py-2" href="#consultation-finish">Finish visit</a> : null}
      </nav> : null}
      <div id="consultation-editor" tabIndex={-1} className="mt-4 grid scroll-mt-24 items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <PatientPanel current={current} />
        {visit ? (
          <PrescriptionPanel
            deps={prescriptionDeps}
            editable={!finalized}
            key={`${visit.id}-${visit.prescription_id ?? "new"}`}
            prescriptionId={visit.prescription_id}
            visitId={visit.id}
            disabled={pending !== null}
            initialConsultation={{
              chief_complaint: visit.chief_complaint,
              clinical_notes: visit.clinical_notes,
              diagnosis: visit.diagnosis,
              follow_up_instructions: visit.follow_up_instructions,
            }}
            onEditStateChange={setPrescriptionState}
            onSaved={(saved) => {
              setState({
                kind: "ready",
                current: {
                  ...current,
                  visit: {
                    ...visit,
                    prescription_id: saved.id,
                    chief_complaint: saved.chief_complaint,
                    clinical_notes: saved.clinical_notes,
                    diagnosis: saved.diagnosis,
                    follow_up_instructions: saved.follow_up_instructions,
                    updated_at: saved.updated_at,
                  },
                },
              });
            }}
          />
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-5 text-sm text-slate-600">
            Start the consultation to record clinical notes and a prescription together.
          </div>
        )}
      </div>
      {visit ? (
        <div className="mt-6 space-y-6">
          {!finalized ? <DiagnosticRequestPanel key={visit.id} visitId={visit.id} disabled={pending !== null} onEditStateChange={setDiagnosticState} /> : null}
          {!finalized ? (
            <div id="consultation-finish" tabIndex={-1} className="scroll-mt-24 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:flex sm:items-center sm:justify-between sm:gap-4">
              <div>
                <p className="font-bold text-emerald-950">
                  Consultation complete?
                </p>
                <p className="mt-1 text-sm text-emerald-800">
                  Finishing finalizes this visit and calls the next waiting
                  serial. Medicines are optional, but save the combined clinical record first.
                </p>
                {unsafeToFinish ? <p role="status" className="mt-2 font-semibold text-amber-900">Save the consultation and prescription, and submit or clear diagnostic requests before finishing. Wait for all saves to complete.</p> : null}
              </div>
              <button
                type="button"
                onClick={onFinish}
                disabled={pending !== null || unsafeToFinish}
                className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white disabled:opacity-60 sm:mt-0"
              >
                {pending === "finish" ? "Finishing…" : "Finish Appointment"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <div id="consultation-reports" tabIndex={-1} className="mt-6 scroll-mt-24">
        <PatientDiagnosticReports key={current.citizen_id} citizenId={current.citizen_id} />
        {historyLoadAction ? <div className="mt-6 border-t border-slate-200 pt-6">
          <MedicalHistoryTimeline key={current.citizen_id} loadAction={historyLoadAction} portal="professional" />
        </div> : null}
      </div>
    </section>
  );
}

function PatientPanel({
  current,
}: {
  current: DoctorCurrentPatientView;
}) {
  const dob = current.patient.date_of_birth;
  return (
    <aside className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
      <p className="text-xs font-bold uppercase tracking-[0.15em] text-sky-700">
        Patient
      </p>
      <p className="mt-2 text-xl font-bold text-slate-950">
        {current.patient.full_name}
      </p>
      <dl className="mt-3 space-y-1 text-sm text-slate-700">
        <div className="flex justify-between">
          <dt className="font-semibold text-slate-600">Gender</dt>
          <dd>{current.patient.gender ?? "—"}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="font-semibold text-slate-600">Date of birth</dt>
          <dd>{dob ?? "—"}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="font-semibold text-slate-600">Age</dt>
          <dd>
            {current.patient.age_years !== null
              ? `${current.patient.age_years} yrs`
              : "—"}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="font-semibold text-slate-600">Blood group</dt>
          <dd>{current.patient.blood_group ?? "—"}</dd>
        </div>
      </dl>
    </aside>
  );
}
