"""Pydantic request/response models for the scoring API."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class OrderItem(BaseModel):
    model_config = {"extra": "ignore"}
    productId: Optional[str] = None
    name: Optional[str] = None
    quantity: float = 1
    price: float = 0.0


class ScoreRequest(BaseModel):
    """An order to score. Either ``totalAmount`` or ``items`` must be present."""

    model_config = {"extra": "ignore"}
    orderId: Optional[str] = None
    userId: str = "unknown"
    totalAmount: Optional[float] = None
    items: List[OrderItem] = Field(default_factory=list)
    createdAt: Optional[Any] = None  # ISO string, epoch, or null (→ now)


class TopFactor(BaseModel):
    feature: str
    label: str
    value: float
    contribution: float
    description: str


class ScoreResponse(BaseModel):
    model_config = {"protected_namespaces": ()}  # allow the model_version field
    score: float
    is_anomaly: bool
    threshold: float
    decision_function: float
    model_version: str
    cold_start: bool
    top_factors: List[TopFactor]
    reasons: List[str]  # flat strings, for the event payload / notifications
