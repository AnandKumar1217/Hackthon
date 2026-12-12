from dataclasses import dataclass


@dataclass(frozen=True)
class IntelligenceConfig:
    ruleset_version: str = "FPI-Ruleset-v3.0-demo"
    duplicate_max_distance_meters: float = 600.0
    duplicate_exact_distance_meters: float = 120.0
    duplicate_time_window_minutes: float = 180.0
    blur_laplacian_threshold: float = 60.0
    low_light_mean_luma_threshold: float = 42.0
    min_resolution_px: int = 160
    max_pipeline_retries: int = 1
    onnx_models_dir: str = "./models_onnx"


intelligence_config = IntelligenceConfig()
