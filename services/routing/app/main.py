import logging
import secrets

from fastapi import Depends, FastAPI, Header, HTTPException

from .config import get_settings
from .models import OptimizeRequest, OptimizeResponse
from .solver import optimize

settings = get_settings()
logging.basicConfig(
    level=settings.log_level,
    format='{"level":"%(levelname)s","service":"routesphere-routing","message":"%(message)s"}',
)
logger = logging.getLogger("routesphere.routing")

app = FastAPI(
    title="RouteSphere Route Optimization Service",
    version="1.0.0",
    description=(
        "Deterministic nearest-neighbour + 2-opt sequencing with vehicle capacity and "
        "delivery-window evaluation. Stateless: it does not own database records."
    ),
)


async def verify_api_key(x_api_key: str | None = Header(default=None)) -> None:
    if not x_api_key or not secrets.compare_digest(x_api_key, settings.routing_api_key):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


@app.get("/health/live")
async def health_live():
    return {"status": "ok", "service": settings.service_name}


@app.get("/health/ready")
async def health_ready():
    return {"status": "ready"}


@app.get("/")
async def root():
    return {"service": settings.service_name, "docs": "/docs", "ownership": "stateless"}


@app.post(
    "/v1/optimize",
    response_model=OptimizeResponse,
    dependencies=[Depends(verify_api_key)],
)
async def optimize_route(request: OptimizeRequest) -> OptimizeResponse:
    result = optimize(request)
    logger.info(
        "optimized stops=%s unassigned=%s distance_km=%s violations=%s",
        len(result.stops),
        len(result.unassigned),
        result.total_distance_km,
        len(result.violations),
    )
    return result
