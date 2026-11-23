from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response, status
from sqlalchemy.orm import Session

from app.appointments.dependencies import (
    get_current_verified_doctor_for_chamber,
)
from app.core.exceptions import HealthLinkError
from app.db.session import get_db
from app.prescriptions.dependencies import (
    PrescriptionAccess,
    get_prescription_access,
)
from app.prescriptions.schemas import (
    PrescriptionCreateRequest,
    PrescriptionUpdateRequest,
    PrescriptionView,
)
from app.prescriptions.service import PrescriptionsService, _prescription_view
from app.professionals.dependencies import ProfessionalAuthContext
from app.visits.models import MedicalVisit
from app.clinical_audit.service import AuditService
from app.prescriptions.models import Prescription


visits_prescription_router = APIRouter(
    prefix="/visits",
    tags=["prescriptions"],
)

prescriptions_router = APIRouter(
    prefix="/prescriptions",
    tags=["prescriptions"],
)


@visits_prescription_router.post(
    "/{visit_id}/prescription",
    response_model=PrescriptionView,
    status_code=status.HTTP_201_CREATED,
    summary="Author a chamber prescription for a visit",
)
def create_prescription_for_visit(
    payload: PrescriptionCreateRequest,
    visit_id: Annotated[uuid.UUID, Path(...)],
    context: Annotated[
        ProfessionalAuthContext,
        Depends(get_current_verified_doctor_for_chamber),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> PrescriptionView:
    visit = db.get(MedicalVisit, visit_id)
    if visit is None:
        raise HealthLinkError("Medical visit not found.", status_code=404)
    if visit.doctor_role_registration_id != context.role_registration.id:
        raise HealthLinkError(
            "Only the verified doctor who owns this visit may author the "
            "prescription.",
            status_code=403,
        )
    AuditService(db).record(auth=context.auth, citizen_id=visit.citizen_id,
        resource_type="PRESCRIPTION", action="CREATE", commit=False)
    return PrescriptionsService(db).create_for_visit(
        doctor_role_registration_id=context.role_registration.id,
        visit_id=visit_id,
        payload=payload,
    )


@prescriptions_router.get(
    "/{prescription_id}",
    response_model=PrescriptionView,
    summary="Read a prescription through the clinical access policy",
)
def get_prescription(
    access: Annotated[
        PrescriptionAccess,
        Depends(get_prescription_access),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> PrescriptionView:
    service = PrescriptionsService(db)
    if access.actor_kind == "citizen":
        assert access.citizen_profile_id is not None
        return service.read_for_citizen(
            access.citizen_profile_id,
            access.prescription_id,
        )
    prescription = db.get(Prescription, access.prescription_id)
    assert prescription is not None
    # Professional access is already resolved by the canonical dependency.
    # Do not reuse the finalized-only citizen service for authorized draft reads.
    result = _prescription_view(
        prescription, can_edit=access.actor_kind == "author_doctor", db=db
    )
    AuditService(db).record(auth=access.auth, citizen_id=prescription.citizen_id,
        resource_type="PRESCRIPTION", resource_id=access.prescription_id,
        access_source=access.access_source)
    return result


@prescriptions_router.put(
    "/{prescription_id}",
    response_model=PrescriptionView,
    summary="Edit a structured prescription as its author doctor",
)
def update_prescription(
    payload: PrescriptionUpdateRequest,
    access: Annotated[
        PrescriptionAccess,
        Depends(get_prescription_access),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> PrescriptionView:
    if (
        access.actor_kind != "author_doctor"
        or access.doctor_role_registration_id is None
    ):
        raise HealthLinkError(
            "Citizens cannot edit prescriptions.", status_code=403
        )
    prescription = db.get(Prescription, access.prescription_id)
    assert prescription is not None
    AuditService(db).record(auth=access.auth, citizen_id=prescription.citizen_id,
        resource_type="PRESCRIPTION", resource_id=prescription.id, action="UPDATE", commit=False)
    return PrescriptionsService(db).update(
        doctor_role_registration_id=access.doctor_role_registration_id,
        prescription_id=access.prescription_id,
        payload=payload,
    )


@prescriptions_router.get(
    "/{prescription_id}/pdf",
    summary="Generate and stream a private prescription PDF after authorization",
    response_class=Response,
)
def stream_prescription_pdf(
    access: Annotated[
        PrescriptionAccess,
        Depends(get_prescription_access),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    payload, file_name = PrescriptionsService(db).stream_pdf(
        access.prescription_id
    )
    if access.actor_kind != "citizen":
        prescription = db.get(Prescription, access.prescription_id)
        assert prescription is not None
        AuditService(db).record(auth=access.auth, citizen_id=prescription.citizen_id,
            resource_type="PRESCRIPTION", resource_id=prescription.id, action="PDF_READ",
            access_source=access.access_source)
    return Response(
        content=payload,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{file_name}"',
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


__all__ = ["prescriptions_router", "visits_prescription_router"]
