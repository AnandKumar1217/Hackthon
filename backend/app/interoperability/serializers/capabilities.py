"""WMS 1.3.0, WMTS 1.0.0 & WFS 2.0 GetCapabilities Metadata Abstractions."""
from typing import Any
from xml.etree import ElementTree as ET

from app.interoperability.serializers.geojson_ogc import OGC_COLLECTIONS


def build_ows_capabilities(*, service: str = "WMS") -> dict[str, Any]:
    svc = (service or "WMS").strip().upper()
    if svc not in {"WMS", "WMTS", "WFS"}:
        raise ValueError("Supported OGC OWS capability descriptors: WMS, WMTS, WFS.")

    if svc == "WMS":
        root = ET.Element("WMS_Capabilities", version="1.3.0")
        service_el = ET.SubElement(root, "Service")
        ET.SubElement(service_el, "Name").text = "WMS"
        ET.SubElement(service_el, "Title").text = "FLOODGUARD Bengaluru OGC WMS Metadata Descriptor"
        ET.SubElement(service_el, "Abstract").text = (
            "Metadata-only WMS 1.3.0 descriptor referencing vector layers rendered client-side. No server-side raster map tiles."
        )
        cap = ET.SubElement(root, "Capability")
        layer_root = ET.SubElement(cap, "Layer")
        ET.SubElement(layer_root, "CRS").text = "EPSG:4326"
        ET.SubElement(layer_root, "CRS").text = "EPSG:3857"
        for col in OGC_COLLECTIONS:
            l_el = ET.SubElement(layer_root, "Layer", queryable="1")
            ET.SubElement(l_el, "Name").text = col["id"]
            ET.SubElement(l_el, "Title").text = col["title"]
        xml_str = ET.tostring(root, encoding="unicode")
        return {
            "service": "WMS",
            "version": "1.3.0",
            "support_level": "METADATA_ONLY",
            "layers": [c["id"] for c in OGC_COLLECTIONS],
            "crs_supported": ["EPSG:4326", "EPSG:3857"],
            "capabilities_xml": xml_str,
        }

    if svc == "WMTS":
        root = ET.Element("Capabilities", version="1.0.0")
        ident = ET.SubElement(root, "ServiceIdentification")
        ET.SubElement(ident, "Title").text = "FLOODGUARD WMTS 1.0.0 TileMatrixSet Abstraction"
        ET.SubElement(ident, "ServiceType").text = "OGC WMTS"
        contents = ET.SubElement(root, "Contents")
        tms = ET.SubElement(contents, "TileMatrixSet")
        ET.SubElement(tms, "Identifier").text = "WebMercatorQuad"
        ET.SubElement(tms, "SupportedCRS").text = "urn:ogc:def:crs:EPSG::3857"
        xml_str = ET.tostring(root, encoding="unicode")
        return {
            "service": "WMTS",
            "version": "1.0.0",
            "support_level": "METADATA_ONLY",
            "tile_matrix_set": "WebMercatorQuad",
            "tile_crs": "EPSG:3857",
            "tile_size_px": 256,
            "layers": [c["id"] for c in OGC_COLLECTIONS],
            "capabilities_xml": xml_str,
        }

    # WFS 2.0.2 bridge
    root = ET.Element("WFS_Capabilities", version="2.0.2")
    ident = ET.SubElement(root, "ServiceIdentification")
    ET.SubElement(ident, "Title").text = "FLOODGUARD WFS 2.0 Gateway (GeoJSON Output)"
    ET.SubElement(ident, "ServiceType").text = "WFS"
    ftl = ET.SubElement(root, "FeatureTypeList")
    for col in OGC_COLLECTIONS:
        ft = ET.SubElement(ftl, "FeatureType")
        ET.SubElement(ft, "Name").text = col["id"]
        ET.SubElement(ft, "Title").text = col["title"]
        ET.SubElement(ft, "DefaultCRS").text = "urn:ogc:def:crs:EPSG::4326"
    xml_str = ET.tostring(root, encoding="unicode")
    return {
        "service": "WFS",
        "version": "2.0.2",
        "support_level": "PARTIAL_GEOJSON_BRIDGE",
        "output_formats": ["application/geo+json", "application/json"],
        "feature_types": [c["id"] for c in OGC_COLLECTIONS],
        "capabilities_xml": xml_str,
    }
