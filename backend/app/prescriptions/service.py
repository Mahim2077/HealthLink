"""Phase 13 prescription service.

Owns the author-only-edit invariant and on-demand PDF rendering. The route
handlers are intentionally thin — they capture HTTP concerns (auth,
status codes) while every multi-step rule lives here so it can be
exercised from unit tests without going through FastAPI.
"""
from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Iterable

from sqlalchemy.orm import Session

from app.citizens.models import CitizenProfile
from app.core.exceptions import HealthLinkError
from app.facilities.models import HealthcareFacility
from app.prescriptions.models import (
    Prescription,
    PrescriptionItem,
)
from app.prescriptions.pdf import (
    PrescriptionDoctor,
    PrescriptionItemView,
    PrescriptionPdfView,
    bangladesh_visit_time,
    generate_prescription_pdf_bytes,
)
from app.prescriptions.repository import PrescriptionsRepository
from app.prescriptions.schemas import (
    PrescriptionCreateRequest,
    PrescriptionItemView as PrescriptionItemViewSchema,
    PrescriptionUpdateRequest,
    PrescriptionView,
)
from app.professionals.models import (
    DoctorRegistrationDetail,
    HealthcareProfessionalProfile,
    ProfessionalRoleRegistration,
)
from app.visits.models import MedicalVisit


# Service-layer mirror of the PDF forbidden-pattern guard. The PDF
# generator raises ``ValueError`` when it detects NID/BCN-style text in
# any item instruction; we want to reject the request with HTTP 400 at
# the API boundary instead of surfacing a 500 from the render step.
_SERVICE_FORBIDDEN_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bnid\b", re.IGNORECASE),
    re.compile(r"\bbcn\b", re.IGNORECASE),
)


def _assert_no_forbidden_payload_text(value: str | None, location: str) -> None:
    if not value:
        return
    for pattern in _SERVICE_FORBIDDEN_PATTERNS:
        if pattern.search(value):
            raise HealthLinkError(
                "Prescription text must not embed NID/BCN identifiers "
                f"({location}).",
                status_code=400,
            )


@dataclass(frozen=True)
class _DoctorHeader:
    """Internal convenience record built from the doctor profile."""

    full_name: str
    designation: str
    bm_dc_registration_no: str
    facility_name: str


def _ensure_visit_doctor_owns_visit(
    visit: MedicalVisit, doctor_role_registration_id: uuid.UUID
) -> None:
    if visit.doctor_role_registration_id != doctor_role_registration_id:
        # The author of the prescription must be the doctor who owns
        # the underlying visit — never a foreign doctor who happens
        # to have arrived at the queue later in the day.
        raise HealthLinkError(
            "Only the verified doctor who owns this visit may author "
            "the prescription.",
            status_code=403,
        )


def _doctor_header_for(
    db: Session, role_registration_id: uuid.UUID, *, facility_id: uuid.UUID
) -> _DoctorHeader:
    registration = db.get(
        ProfessionalRoleRegistration, role_registration_id
    )
    if registration is None:
        raise HealthLinkError(
            "Author doctor role registration could not be resolved.",
            status_code=500,
        )
    profile = db.get(
        HealthcareProfessionalProfile, registration.professional_id
    )
    if profile is None:
        raise HealthLinkError(
            "Author doctor profile could not be resolved.",
            status_code=500,
        )
    doctor_detail = db.get(
        DoctorRegistrationDetail, role_registration_id
    )
    # A reassignment must not relabel the facility of an old encounter.
    facility = db.get(HealthcareFacility, facility_id)
    user = profile.user
    return _DoctorHeader(
        full_name=f"{user.first_name} {user.last_name}",
        designation=(
            doctor_detail.designation
            if doctor_detail else "Medical Practitioner"
        ),
        bm_dc_registration_no=(
            doctor_detail.bmdc_registration_number
            if doctor_detail else ""
        ),
        facility_name=(
            facility.name if facility else "Unspecified facility"
        ),
    )


def _patient_summary(
    db: Session, citizen_id: uuid.UUID, *, visit_date: datetime
) -> tuple[str, str]:
    profile = db.get(CitizenProfile, citizen_id)
    if profile is None:
        raise HealthLinkError(
            "Citizen profile could not be resolved.",
            status_code=500,
        )
    age_label = "Age not provided"
    if profile.date_of_birth is not None:
        # SQLite returns naive timestamps; the application's persisted naive
        # convention is UTC. Age belongs to the Dhaka encounter date, never
        # the date on which a historical PDF happens to be regenerated.
        visit_day = bangladesh_visit_time(visit_date).date()
        years = visit_day.year - profile.date_of_birth.year - (
            (visit_day.month, visit_day.day)
            < (profile.date_of_birth.month, profile.date_of_birth.day)
        )
        age_at_visit = f"{years} years" if years >= 0 else "Age unavailable at visit"
        age_label = f"{age_at_visit} (DOB {profile.date_of_birth.isoformat()})"
    user = profile.user
    return f"{user.first_name} {user.last_name}", age_label


def _serial_label(visit: MedicalVisit) -> str:
    appointment = visit.appointment if visit.appointment is not None else None
    if appointment is None and visit.appointment_id is not None:
        # ``visit`` may not be eager-loaded with appointment in every
        # call site; the appointment_id alone is enough to construct
        # a stable label.
        return f"appointment {visit.appointment_id}"
    if appointment is not None and appointment.serial_number is not None:
        return f"serial {appointment.serial_number}"
    return "walk-in"


def _build_pdf_view(
    db: Session, prescription: Prescription, items: list[PrescriptionItem]
) -> PrescriptionPdfView:
    visit = db.get(MedicalVisit, prescription.visit_id)
    if visit is None:
        raise HealthLinkError(
            "Underlying medical visit could not be resolved.",
            status_code=500,
        )
    doctor_header = _doctor_header_for(
        db, prescription.author_doctor_role_registration_id,
        facility_id=visit.facility_id,
    )
    patient_name, patient_age = _patient_summary(
        db, prescription.citizen_id, visit_date=visit.visit_date
    )
    serial_label = _serial_label(visit)
    pdf_items = tuple(
        PrescriptionItemView(
            medicine_name=item.medicine_name,
            dosage=item.dosage,
            frequency=item.frequency,
            duration=item.duration,
            instructions=item.instructions,
        )
        for item in items
    )
    return PrescriptionPdfView(
        prescription_id=str(prescription.id),
        visit_date=visit.visit_date,
        doctor=PrescriptionDoctor(
            full_name=doctor_header.full_name,
            bm_dc_registration_no=doctor_header.bm_dc_registration_no,
            designation=doctor_header.designation,
            facility_name=doctor_header.facility_name,
        ),
        patient_name=patient_name,
        patient_age=patient_age,
        serial_label=serial_label,
        items=pdf_items,
        chief_complaint=visit.chief_complaint,
        clinical_notes=visit.clinical_notes,
        diagnosis=visit.diagnosis,
        follow_up_instructions=visit.follow_up_instructions,
        diagnostic_information=prescription.diagnostic_information,
        medical_advice=prescription.medical_advice,
        notes=prescription.notes,
    )


def _validate_payload_text(
    chief_complaint: str | None,
    clinical_notes: str | None,
    diagnosis: str | None,
    follow_up_instructions: str | None,
    diagnostic_information: str | None,
    medical_advice: str | None,
    notes: str | None,
    items: Iterable,
) -> None:
    """Reject prescription text that would render NID/BCN into the PDF.

    The PDF generator performs the same scan; this service-level check
    guarantees the request fails with HTTP 400 instead of an internal
    server error and gives a stable code path for tests.
    """
    for location, value in (
        ("chief_complaint", chief_complaint),
        ("clinical_notes", clinical_notes),
        ("diagnosis", diagnosis),
        ("follow_up_instructions", follow_up_instructions),
        ("diagnostic_information", diagnostic_information),
        ("medical_advice", medical_advice),
        ("notes", notes),
    ):
        _assert_no_forbidden_payload_text(value, location)
    for index, item in enumerate(items):
        _assert_no_forbidden_payload_text(
            item.medicine_name, f"items[{index}].medicine_name"
        )
        _assert_no_forbidden_payload_text(
            item.dosage, f"items[{index}].dosage"
        )
        _assert_no_forbidden_payload_text(
            item.frequency, f"items[{index}].frequency"
        )
        _assert_no_forbidden_payload_text(
            item.duration, f"items[{index}].duration"
        )
        _assert_no_forbidden_payload_text(
            item.instructions, f"items[{index}].instructions"
        )


def _materialise_items(payload_items: Iterable) -> list[PrescriptionItem]:
    return [
        PrescriptionItem(
            id=uuid.uuid4(),
            medicine_name=item.medicine_name,
            dosage=item.dosage,
            frequency=item.frequency,
            duration=item.duration,
            instructions=item.instructions,
        )
        for item in payload_items
    ]


def _prescription_view(
    prescription: Prescription, *, can_edit: bool = False, db: Session | None = None
) -> PrescriptionView:
    visit = prescription.visit
    record_context = {}
    if db is not None:
        doctor = _doctor_header_for(
            db, prescription.author_doctor_role_registration_id, facility_id=visit.facility_id
        )
        patient_name, _ = _patient_summary(db, prescription.citizen_id, visit_date=visit.visit_date)
        record_context = dict(
            patient_name=patient_name,
            doctor_name=doctor.full_name,
            facility_name=doctor.facility_name,
            encounter_at=visit.visit_date,
            visit_status=visit.status,
        )
    return PrescriptionView(
        id=prescription.id,
        visit_id=prescription.visit_id,
        citizen_id=prescription.citizen_id,
        author_doctor_role_registration_id=prescription.author_doctor_role_registration_id,
        chief_complaint=visit.chief_complaint,
        clinical_notes=visit.clinical_notes,
        diagnosis=visit.diagnosis,
        follow_up_instructions=visit.follow_up_instructions,
        diagnostic_information=prescription.diagnostic_information,
        medical_advice=prescription.medical_advice,
        notes=prescription.notes,
        items=[
            PrescriptionItemViewSchema(
                id=item.id,
                medicine_name=item.medicine_name,
                dosage=item.dosage,
                frequency=item.frequency,
                duration=item.duration,
                instructions=item.instructions,
            )
            for item in prescription.items
        ],
        can_edit=can_edit,
        created_at=prescription.created_at,
        updated_at=prescription.updated_at,
        **record_context,
    )


def _apply_clinical_record(
    visit: MedicalVisit,
    payload: PrescriptionCreateRequest | PrescriptionUpdateRequest,
) -> None:
    requested = {
        field: getattr(payload, field)
        for field in (
            "chief_complaint",
            "clinical_notes",
            "diagnosis",
            "follow_up_instructions",
        )
        if field in payload.model_fields_set
    }
    if visit.status != "DRAFT":
        changed = any(getattr(visit, field) != value for field, value in requested.items())
        if changed:
            raise HealthLinkError(
                "Clinical notes cannot be changed after the visit is finalized.",
                status_code=409,
            )
        return
    for field, value in requested.items():
        setattr(visit, field, value)


class PrescriptionsService:
    """Author-only-edit prescription lifecycle for chamber visits."""

    def __init__(self, db: Session) -> None:
        self._db = db
        self._repository = PrescriptionsRepository(db)

    def _reload_view(
        self, prescription_id: uuid.UUID, *, can_edit: bool = False
    ) -> PrescriptionView:
        self._db.expire_all()
        prescription = self._repository.get_prescription_by_id(
            prescription_id
        )
        if prescription is None:  # pragma: no cover - invariant protection.
            raise HealthLinkError(
                "Prescription could not be reloaded.", status_code=500
            )
        return _prescription_view(prescription, can_edit=can_edit)

    def _commit_structured_record(
        self,
        prescription: Prescription,
    ) -> PrescriptionView:
        """Commit only structured data; PDFs are rendered for each read."""

        self._db.commit()
        return self._reload_view(prescription.id, can_edit=True)

    # ---- read paths ---------------------------------------------------

    def read_for_doctor(
        self,
        doctor_role_registration_id: uuid.UUID,
        prescription_id: uuid.UUID,
    ) -> PrescriptionView:
        prescription = self._repository.get_prescription_by_id(prescription_id)
        if prescription is None:
            raise HealthLinkError(
                "Prescription not found.", status_code=404
            )
        # This author-specific helper retains visit ownership as a service
        # invariant. The canonical route also supports policy-authorized
        # professional readers without granting them author/edit privileges.
        visit = self._repository.get_visit_for_prescription(prescription)
        if visit is None:
            raise HealthLinkError(
                "Underlying medical visit could not be resolved.",
                status_code=404,
            )
        if visit.doctor_role_registration_id != doctor_role_registration_id:
            raise HealthLinkError(
                "This prescription does not belong to your chamber "
                "queue.",
                status_code=403,
            )
        return _prescription_view(prescription, can_edit=True, db=self._db)

    def read_for_citizen(
        self,
        citizen_id: uuid.UUID,
        prescription_id: uuid.UUID,
    ) -> PrescriptionView:
        prescription = self._repository.get_prescription_by_id(prescription_id)
        if (
            prescription is None
            or prescription.citizen_id != citizen_id
            or prescription.visit is None
            or prescription.visit.status != "FINALIZED"
        ):
            raise HealthLinkError(
                "Prescription not found.", status_code=404
            )
        return _prescription_view(prescription, db=self._db)

    # ---- write paths --------------------------------------------------

    def create_for_visit(
        self,
        doctor_role_registration_id: uuid.UUID,
        visit_id: uuid.UUID,
        payload: PrescriptionCreateRequest,
    ) -> PrescriptionView:
        visit = self._db.get(MedicalVisit, visit_id)
        if visit is None:
            raise HealthLinkError(
                "Medical visit not found.", status_code=404
            )
        _ensure_visit_doctor_owns_visit(visit, doctor_role_registration_id)
        if self._repository.get_prescription_for_visit(visit_id) is not None:
            raise HealthLinkError(
                "A prescription already exists for this visit; use PUT "
                "to update it.",
                status_code=409,
            )
        _validate_payload_text(
            payload.chief_complaint,
            payload.clinical_notes,
            payload.diagnosis,
            payload.follow_up_instructions,
            payload.diagnostic_information,
            payload.medical_advice,
            payload.notes,
            payload.items,
        )
        _apply_clinical_record(visit, payload)
        prescription = Prescription(
            id=uuid.uuid4(),
            visit_id=visit_id,
            citizen_id=visit.citizen_id,
            author_doctor_role_registration_id=doctor_role_registration_id,
            diagnostic_information=payload.diagnostic_information,
            medical_advice=payload.medical_advice,
            notes=payload.notes,
            items=_materialise_items(payload.items),
        )
        self._db.add(prescription)
        self._db.flush()
        return self._commit_structured_record(prescription)

    def update(
        self,
        doctor_role_registration_id: uuid.UUID,
        prescription_id: uuid.UUID,
        payload: PrescriptionUpdateRequest,
    ) -> PrescriptionView:
        prescription = self._repository.get_prescription_by_id(prescription_id)
        if prescription is None:
            raise HealthLinkError(
                "Prescription not found.", status_code=404
            )
        if (
            prescription.author_doctor_role_registration_id
            != doctor_role_registration_id
        ):
            raise HealthLinkError(
                "Only the author doctor may edit this prescription.",
                status_code=403,
            )
        visit = self._repository.get_visit_for_prescription(prescription)
        if visit is None:
            raise HealthLinkError(
                "Underlying medical visit could not be resolved.",
                status_code=404,
            )
        _ensure_visit_doctor_owns_visit(visit, doctor_role_registration_id)
        _validate_payload_text(
            payload.chief_complaint,
            payload.clinical_notes,
            payload.diagnosis,
            payload.follow_up_instructions,
            payload.diagnostic_information,
            payload.medical_advice,
            payload.notes,
            payload.items,
        )
        _apply_clinical_record(visit, payload)

        prescription.diagnostic_information = payload.diagnostic_information
        prescription.medical_advice = payload.medical_advice
        prescription.notes = payload.notes
        self._repository.replace_items(
            prescription, _materialise_items(payload.items)
        )
        return self._commit_structured_record(prescription)

    # ---- pdf streaming ------------------------------------------------

    def stream_pdf(
        self,
        prescription_id: uuid.UUID,
    ) -> tuple[bytes, str]:
        prescription = self._repository.get_prescription_by_id(prescription_id)
        if prescription is None:
            raise HealthLinkError(
                "Prescription not found.", status_code=404
            )
        view = _build_pdf_view(
            self._db, prescription, list(prescription.items)
        )
        return (
            generate_prescription_pdf_bytes(view),
            f"prescription-{prescription.id}.pdf",
        )


__all__ = [
    "PrescriptionsService",
    "_prescription_view",
]
