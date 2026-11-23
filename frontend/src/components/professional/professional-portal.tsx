"use client";

import {
  ArrowRightIcon,
  ClipboardDocumentCheckIcon,
} from "@heroicons/react/24/outline";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";

import { usePortalAuth } from "@/components/auth/auth-provider";
import { ProfessionalCareOverview } from "@/components/dashboards/care-overview";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/async-state";
import { citizenErrorMessage } from "@/lib/citizen/presentation";
import { loadProfessionalMe } from "@/lib/professional/api";
import type { ProfessionalMe } from "@/lib/professional/types";
import { ProfessionalCitizenProfileLink, ProfessionalCitizenProfileSetup } from "./citizen-profile-setup";

type ProfessionalPortalMode = "dashboard" | "status" | "citizen-profile";

function ProfessionalGuard({ children }: { children: ReactNode }) {
  const auth = usePortalAuth("PROFESSIONAL");
  const [failed, setFailed] = useState(false);
  const status = auth.status;
  const refresh = auth.refreshSession;

  useEffect(() => {
    if (status === "authenticated") return;
    let active = true;
    void refresh().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [refresh, status]);

  if (status === "unauthenticated" && !failed) {
    return (
      <main className="flex flex-1 items-center px-5 py-12" id="main-content">
        <LoadingState description="Checking for a Professional session." label="Checking Professional session" />
      </main>
    );
  }
  if (status === "unauthenticated") {
    return (
      <main className="flex flex-1 items-center px-5 py-12" id="main-content">
        <EmptyState
          action={
            <Link className="inline-flex min-h-11 items-center rounded-xl bg-sky-700 px-5 text-sm font-bold text-white" href="/professional/login">
              Professional sign in
            </Link>
          }
          message="Sign in with your NID and selected role."
          title="Professional sign in required"
        />
      </main>
    );
  }
  if (!auth.isRequiredPortal) {
    return (
      <main className="flex flex-1 items-center px-5 py-12" id="main-content">
        <EmptyState message="This session belongs to another HealthLink portal." title="Professional Portal access required" />
      </main>
    );
  }
  return <Fragment key={auth.claims?.sid}>{children}</Fragment>;
}

function StatusBadge({ status }: { status: ProfessionalMe["verification_status"] }) {
  const label = status === "VERIFIED" ? "Verified" : status === "PENDING" ? "Under review" : "Not approved";
  const style = status === "VERIFIED"
    ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
    : status === "PENDING"
      ? "bg-amber-50 text-amber-800 ring-amber-100"
      : "bg-rose-50 text-rose-700 ring-rose-100";
  return (
    <span className={"inline-flex rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset " + style}>
      {label}
    </span>
  );
}

function ProfessionalPortalContent({
  mode,
  verifiedDoctorSlot,
}: {
  mode: ProfessionalPortalMode;
  verifiedDoctorSlot?: ReactNode;
}) {
  const [record, setRecord] = useState<ProfessionalMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void loadProfessionalMe().then(
      (value) => {
        if (active) {
          setRecord(value);
          setError(null);
        }
      },
      (reason) => {
        if (active) {
          setError(citizenErrorMessage(reason, "We could not load this professional role."));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [version]);

  const retry = useCallback(() => {
    setRecord(null);
    setError(null);
    setVersion((value) => value + 1);
  }, []);

  if (!record && !error) {
    return (
      <main className="flex flex-1 items-center px-5 py-12" id="main-content">
        <LoadingState description="Loading the selected professional role." label="Loading Professional Portal" />
      </main>
    );
  }
  if (error) {
    return (
      <main className="flex flex-1 items-center px-5 py-12" id="main-content">
        <ErrorState message={error} onAction={retry} title="Professional Portal unavailable" />
      </main>
    );
  }
  if (!record) return null;

  if (mode === "citizen-profile") {
    return <ProfessionalCitizenProfileSetup hasProfile={record.has_citizen_profile} />;
  }

  const verified = record.verification_status === "VERIFIED";
  if (mode === "dashboard" && !verified) {
    return (
      <main className="flex flex-1 items-center px-5 py-12" id="main-content">
        <EmptyState
          action={
            <Link className="inline-flex min-h-11 items-center rounded-xl bg-sky-700 px-5 text-sm font-bold text-white" href="/professional/status">
              View verification status
            </Link>
          }
          message="Clinical workspace access begins only after this selected role is verified."
          title={record.verification_status + " role is restricted"}
        />
      </main>
    );
  }

  if (mode === "status") {
    return (
      <main className="hl-page" id="main-content">
        <header className="hl-page-header">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-700">Professional access</p>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-[-0.045em] text-slate-950 sm:text-4xl">
            Verification status
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            Review the standing of the role selected for this Professional Portal session.
          </p>
        </header>

        <section className="hl-card mt-8 max-w-3xl p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100">
              <ClipboardDocumentCheckIcon aria-hidden="true" className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-2xl font-bold tracking-tight text-slate-950">{record.role_name}</h2>
                <StatusBadge status={record.verification_status} />
              </div>
              <p className="mt-3 text-sm text-slate-600">Designation: {record.designation}</p>
            </div>
          </div>

          {record.rejection_reason ? (
            <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-rose-700">Reason</p>
              <p className="mt-2 text-sm leading-6 text-rose-900">{record.rejection_reason}</p>
            </div>
          ) : null}

          {verified ? (
            <Link className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-700 px-5 text-sm font-bold text-white hover:bg-sky-800" href="/professional/dashboard">
              Enter role dashboard
              <ArrowRightIcon aria-hidden="true" className="size-4" />
            </Link>
          ) : (
            <p className="mt-6 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">
              Clinical tools become available after this role is verified.
            </p>
          )}
          {typeof record.has_citizen_profile === "boolean" ? (
            <div className="mt-5"><ProfessionalCitizenProfileLink hasProfile={record.has_citizen_profile} /></div>
          ) : null}
        </section>
      </main>
    );
  }

  return (
    <main className="hl-page" id="main-content">
      <header className="hl-page-header">
        <h1 className="font-display text-3xl font-bold sm:text-4xl">My workspace</h1>
        <p className="mt-2 text-sm font-semibold text-slate-700">
          {record.role_name} · {record.facility?.name ?? "No facility linked"}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {verified && record.role_code === "DOCTOR" ? <>
            <Link className="hl-button-primary" href="/professional/chamber">Open chamber queue</Link>
            <Link className="hl-button-secondary" href="/professional/visits">Open current consultation</Link>
          </> : null}
          {verified && record.role_code === "LAB_TECHNICIAN" ? (
            <Link className="hl-button-primary" href="/professional/diagnostics">Open lab sessions</Link>
          ) : null}
          <Link className="hl-button-secondary" href="/professional/status">Verification details</Link>
        </div>
      </header>

      {verified && (record.role_code === "DOCTOR" || record.role_code === "LAB_TECHNICIAN") ? (
        <ProfessionalCareOverview role={record.role_code} />
      ) : null}
      {typeof record.has_citizen_profile === "boolean" ? (
        <div className="mt-5"><ProfessionalCitizenProfileLink hasProfile={record.has_citizen_profile} /></div>
      ) : null}
      {verified && record.role_code === "DOCTOR" && verifiedDoctorSlot ? (
        <div className="mt-6">{verifiedDoctorSlot}</div>
      ) : null}
    </main>
  );
}

export function ProfessionalPortal({
  mode,
  verifiedDoctorSlot,
}: {
  mode: ProfessionalPortalMode;
  verifiedDoctorSlot?: ReactNode;
}) {
  return (
    <ProfessionalGuard>
      <ProfessionalPortalContent mode={mode} verifiedDoctorSlot={verifiedDoctorSlot} />
    </ProfessionalGuard>
  );
}
