"""ExactPlaces v2 zero-dependency Python SDK."""

from .client import (
    DEFAULT_BASE_URL,
    ExactPlacesClient,
    ExactPlacesError,
    StaticMapMarker,
    normalize_base_url,
)

__all__ = [
    "DEFAULT_BASE_URL",
    "ExactPlacesClient",
    "ExactPlacesError",
    "StaticMapMarker",
    "normalize_base_url",
]
__version__ = "1.0.0"
