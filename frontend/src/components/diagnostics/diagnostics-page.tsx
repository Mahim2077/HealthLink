"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePortalAuth } from "@/components/auth/auth-provider";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/async-state";
import { listCitizenDiagnostics, listProfessionalDiagnostics, transitionDiagnosticTest } from "@/lib/diagnostics/api";
import { loadProfessionalMe } from "@/lib/professional/api";
import type { ProfessionalMe } from "@/lib/professional/types";
import type { TestChoice } from "@/lib/diagnostics/session-api";
import { CitizenDiagnosticTrends } from "./citizen-lab-reports";
import { DiagnosticList } from "./diagnostic-list";
import { DiagnosticSessions } from "./diagnostic-sessions";

function ProfessionalDiagnostics() {
  const [me, setMe] = useState<ProfessionalMe | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    void loadProfessionalMe().then(value => { if (active) { setMe(value); setError(""); } }, () => {
      if (active) setError("We could not verify your professional role.");
    });
    return () => { active = false; };
  }, [version]);
  if (error) return <ErrorState message={error} onAction={() => { setError(""); setVersion(v => v + 1); }} />;
  if (!me) return <LoadingState label="Loading diagnostics" />;
  if (me.verification_status !== "VERIFIED" || !["DOCTOR", "LAB_TECHNICIAN"].includes(me.role_code)) {
    return <EmptyState title="Diagnostics unavailable" message="A verified Doctor or Lab Technician role is required." />;
  }
  if (me.role_code === "DOCTOR") return <DiagnosticList loadAction={listProfessionalDiagnostics} role="doctor" transitionAction={transitionDiagnosticTest} />;
  return <div className="space-y-8">
    <DiagnosticSessions lab doctorAssignedTests={
      <DiagnosticList loadAction={listProfessionalDiagnostics} role="lab" transitionAction={transitionDiagnosticTest} />
    } />
  </div>;
}

const diagnosticViews = [
  { id: "arrange", label: "To arrange" },
  { id: "sessions", label: "Lab sessions" },
  { id: "reports", label: "Reports" },
] as const;
const loadRecommendations = (page?: number) => listCitizenDiagnostics(page, false);
const loadCompletedRequests = (page?: number) => listCitizenDiagnostics(page, true);

function CitizenDiagnostics() {
  const [view, setView] = useState<(typeof diagnosticViews)[number]["id"]>("arrange");
  const [selection, setSelection] = useState<TestChoice | null>(null);
  const sessionsTab = useRef<HTMLButtonElement>(null);
  const showSessions = useCallback(() => {
    setView("sessions");
    sessionsTab.current?.focus();
  }, []);
  return <div className="space-y-5">
    <div aria-label="Diagnostic views" role="group" className="flex flex-wrap gap-2">
      {diagnosticViews.map(item => <button
        key={item.id}
        ref={item.id === "sessions" ? sessionsTab : undefined}
        aria-pressed={view === item.id}
        className={view === item.id ? "hl-button-primary" : "hl-button-secondary"}
        onClick={() => setView(item.id)}
        type="button"
      >{item.label}</button>)}
    </div>
    {view === "arrange" ? <>
      <DiagnosticSessions key="arrange" citizenView="arrange" selection={selection} onSelection={setSelection} onCreated={showSessions} />
      <section className="space-y-3" aria-labelledby="doctor-recommendations">
        <h2 className="text-xl font-bold" id="doctor-recommendations">Tests recommended by your doctor</h2>
        <p className="text-sm text-slate-600">Arrange a recommended test at a participating facility of your choice.</p>
        <DiagnosticList loadAction={loadRecommendations} role="citizen" onStart={setSelection} />
      </section>
    </> : view === "sessions" ? <DiagnosticSessions key="sessions" /> : <>
      <DiagnosticSessions key="reports" citizenView="reports" />
      <section className="space-y-3" aria-labelledby="completed-test-requests">
        <h2 id="completed-test-requests" className="text-xl font-bold">Results linked to doctor requests</h2>
        <DiagnosticList loadAction={loadCompletedRequests} role="citizen" />
      </section>
      <CitizenDiagnosticTrends />
    </>}
  </div>;
}

export function DiagnosticsPage({ portal }: { portal: "CITIZEN" | "PROFESSIONAL" }) {
  const auth = usePortalAuth(portal);
  const { status, refreshSession } = auth;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (status === "authenticated") return;
    let active = true;
    void refreshSession().catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [status, refreshSession]);
  const content = status !== "authenticated" ? (
    failed ? <EmptyState title="Sign in required" message="Sign in to view diagnostic tests." action={<Link href={`/${portal.toLowerCase()}/login`}>Sign in</Link>} /> : <LoadingState label="Checking session" />
  ) : !auth.isRequiredPortal ? <EmptyState title="Portal access required" message="This session belongs to another HealthLink portal." /> : portal === "CITIZEN" ? (
    <CitizenDiagnostics key={auth.claims?.sid} />
  ) : <ProfessionalDiagnostics key={auth.claims?.sid} />;
  return <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10 sm:px-8" id="main-content">
    <header className="border-b border-slate-200 pb-7">
      <p className="text-xs font-bold uppercase tracking-[0.15em] text-[var(--portal-strong)]">Diagnostics</p>
      <h1 className="mt-3 text-3xl font-bold text-slate-950">Diagnostic tests</h1>
      <p className="mt-2 text-sm text-slate-600">{portal === "CITIZEN" ? "Track requests, open finalized results, and review numeric trends in one place." : "Track requests, assignments and progress."}</p>
    </header>
    <div className="mt-8">{content}</div>
  </main>;
}
