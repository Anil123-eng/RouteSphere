import math

EARTH_RADIUS_KM = 6371.0088
ROAD_FACTOR = 1.25


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in kilometres."""
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def road_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Haversine distance adjusted by a conservative road-network factor."""
    return haversine_km(lat1, lng1, lat2, lng2) * ROAD_FACTOR


def implied_speed_kph(
    lat1: float, lng1: float, lat2: float, lng2: float, seconds: float
) -> float:
    if seconds <= 0:
        return float("inf")
    return (haversine_km(lat1, lng1, lat2, lng2) / seconds) * 3600
