"""Pydantic schemas for Land Sniper configuration requests."""

from typing import Literal

from pydantic import BaseModel, Field


class LandSniperConfigRequest(BaseModel):
    """Payload to update scheduled Land Sniper settings."""

    enabled: bool = False
    mode: Literal["specific_plot", "scan_blocks", "expand_home"] = "scan_blocks"
    target_plot_id: str = Field(default="", max_length=320)
    blocks: list[str] = Field(default_factory=list, max_length=24)
    with_house: bool = False
    preferred_size: Literal[0, 1, 2, 4] = 1
    max_price_milli: int = Field(default=0, ge=0)
    min_balance_after_milli: int = Field(default=0, ge=0)
    interval_seconds: int = Field(default=15, ge=5, le=3600)
    schedule_enabled: bool = False
    start_time: str = Field(default="00:00", pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(default="23:59", pattern=r"^\d{2}:\d{2}$")
    auto_stop_on_success: bool = True
