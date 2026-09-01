import { useRef, useState } from "react";
import { MapContainer, Polyline, TileLayer } from "react-leaflet";
import {
  area,
  buffer,
  distance,
  feature,
  featureCollection,
  length,
  lineString,
  point,
  simplify,
} from "@turf/turf";
import wellknown from "wellknown";
import * as shapefile from "shapefile";

const geometryTypes = [
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
];

function asFeatureCollection(value) {
  if (value?.type === "FeatureCollection") return value;
  if (value?.type === "Feature") return featureCollection([value]);
  if (geometryTypes.includes(value?.type))
    return featureCollection([feature(value)]);
  throw new Error("Expected a GeoJSON geometry, Feature, or FeatureCollection");
}

function parseGeoJSON(text) {
  return asFeatureCollection(JSON.parse(text));
}

function allCoordinates(value, result = []) {
  if (!Array.isArray(value)) return result;
  if (value.length >= 2 && value.every((item) => typeof item === "number"))
    result.push(value);
  else value.forEach((item) => allCoordinates(item, result));
  return result;
}

function boundsOf(collection) {
  const coordinates = collection.features.flatMap((item) =>
    allCoordinates(item.geometry?.coordinates),
  );
  if (!coordinates.length) throw new Error("No coordinates found");
  const xs = coordinates.map((item) => item[0]);
  const ys = coordinates.map((item) => item[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function csvValue(value) {
  return JSON.stringify(value ?? "");
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2)
    throw new Error("CSV needs a header and at least one row");
  const headers = lines[0].split(",").map((item) => item.trim().toLowerCase());
  const latitudeIndex = headers.findIndex((item) =>
    ["lat", "latitude", "y"].includes(item),
  );
  const longitudeIndex = headers.findIndex((item) =>
    ["lon", "lng", "longitude", "x"].includes(item),
  );
  if (latitudeIndex < 0 || longitudeIndex < 0)
    throw new Error("CSV must contain latitude and longitude columns");
  const features = lines.slice(1).map((line) => {
    const values = line.split(",").map((item) => item.trim());
    const latitude = Number(values[latitudeIndex]);
    const longitude = Number(values[longitudeIndex]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
      throw new Error("CSV contains an invalid coordinate");
    const properties = Object.fromEntries(
      headers.map((header, index) => [header, values[index] ?? ""]),
    );
    return point([longitude, latitude], properties);
  });
  return featureCollection(features);
}

function parseKml(text) {
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("Invalid KML XML");
  const features = [...document.querySelectorAll("Placemark")].flatMap(
    (placemark) => {
      const name = placemark.querySelector("name")?.textContent?.trim() || "";
      return [...placemark.querySelectorAll("Point,LineString,Polygon")]
        .map((geometryNode) => {
          const coordinates =
            geometryNode
              .querySelector("coordinates")
              ?.textContent.trim()
              .split(/\s+/)
              .map((item) => item.split(",").slice(0, 2).map(Number)) || [];
          if (
            !coordinates.length ||
            coordinates.some((item) =>
              item.some((value) => !Number.isFinite(value)),
            )
          )
            return null;
          const type = geometryNode.tagName;
          const geometry =
            type === "Point"
              ? point(coordinates[0]).geometry
              : type === "LineString"
                ? lineString(coordinates).geometry
                : {
                    type: "Polygon",
                    coordinates: [[...coordinates, coordinates[0]]],
                  };
          return feature(geometry, { name });
        })
        .filter(Boolean);
    },
  );
  if (!features.length) throw new Error("No supported Placemarks found");
  return featureCollection(features);
}

function toKml(collection) {
  const placemarks = collection.features
    .map((item) => {
      const name = item.properties?.name || item.properties?.id || "Feature";
      const geometry = item.geometry;
      const coordinates = (pairs) =>
        pairs.map((pair) => pair.join(",")).join(" ");
      const polygon = (rings) =>
        `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coordinates(rings[0])}</coordinates></LinearRing></outerBoundaryIs>${rings
          .slice(1)
          .map(
            (ring) =>
              `<innerBoundaryIs><LinearRing><coordinates>${coordinates(ring)}</coordinates></LinearRing></innerBoundaryIs>`,
          )
          .join("")}</Polygon>`;
      const geometryMarkup =
        geometry.type === "Point"
          ? `<Point><coordinates>${geometry.coordinates.join(",")}</coordinates></Point>`
          : geometry.type === "MultiPoint"
            ? `<MultiGeometry>${geometry.coordinates.map((pair) => `<Point><coordinates>${pair.join(",")}</coordinates></Point>`).join("")}</MultiGeometry>`
            : geometry.type === "LineString"
              ? `<LineString><coordinates>${coordinates(geometry.coordinates)}</coordinates></LineString>`
              : geometry.type === "MultiLineString"
                ? `<MultiGeometry>${geometry.coordinates.map((line) => `<LineString><coordinates>${coordinates(line)}</coordinates></LineString>`).join("")}</MultiGeometry>`
                : geometry.type === "Polygon"
                  ? polygon(geometry.coordinates)
                  : geometry.type === "MultiPolygon"
                    ? `<MultiGeometry>${geometry.coordinates.map(polygon).join("")}</MultiGeometry>`
                    : "";
      return geometryMarkup
        ? `<Placemark><name>${name}</name>${geometryMarkup}</Placemark>`
        : "";
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${placemarks}</Document></kml>`;
}

function toCsv(collection) {
  const rows = collection.features.map((item, index) => ({
    index: index + 1,
    geometry: item.geometry?.type || "",
    coordinates: JSON.stringify(item.geometry?.coordinates || ""),
    ...item.properties,
  }));
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [
    columns,
    ...rows.map((row) => columns.map((column) => csvValue(row[column]))),
  ]
    .map((row) => row.join(","))
    .join("\n");
}

function AdvancedTools() {
  const [mode, setMode] = useState("geometry");
  const [operation, setOperation] = useState("bounds");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [message, setMessage] = useState("");
  const [bufferDistance, setBufferDistance] = useState("1");
  const [tolerance, setTolerance] = useState("0.01");
  const [gapThreshold, setGapThreshold] = useState("0.1");
  const [routeData, setRouteData] = useState(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileRef = useRef(null);
  const geoJsonFileRef = useRef(null);

  const importGeoJSONFile = async (file) => {
    if (!file) return;
    const fileName = file.name.toLowerCase();
    if (!fileName.endsWith(".json") && !fileName.endsWith(".geojson")) {
      setMessage("Error: Choose a .json or .geojson file");
      return;
    }
    try {
      setInput(await file.text());
      setOutput("");
      setRouteData(null);
      setMessage(`${file.name} loaded into the Input box`);
    } catch (error) {
      setMessage(`Error: ${error.message}`);
    }
  };

  const importGeoJSON = async (event) => {
    await importGeoJSONFile(event.target.files?.[0]);
    event.target.value = "";
  };

  const onDrop = async (event) => {
    event.preventDefault();
    setIsDraggingFile(false);
    await importGeoJSONFile(event.dataTransfer.files?.[0]);
  };

  const runGeometry = () => {
    try {
      const collection = parseGeoJSON(input);
      let result;
      if (operation === "bounds") result = { bounds: boundsOf(collection) };
      if (operation === "buffer")
        result = buffer(collection, Number(bufferDistance), {
          units: "kilometers",
        });
      if (operation === "simplify")
        result = simplify(collection, {
          tolerance: Number(tolerance),
          highQuality: true,
        });
      if (operation === "merge")
        result = featureCollection(collection.features);
      if (operation === "split")
        result = featureCollection(
          collection.features.flatMap((item) =>
            item.geometry?.type === "LineString" &&
            item.geometry.coordinates.length > 2
              ? item.geometry.coordinates
                  .slice(0, -1)
                  .map((_, index) =>
                    lineString(
                      [
                        item.geometry.coordinates[index],
                        item.geometry.coordinates[index + 1],
                      ],
                      item.properties,
                    ),
                  )
              : [item],
          ),
        );
      setOutput(JSON.stringify(result, null, 2));
      setMessage(
        operation === "bounds"
          ? `Bounds: ${result.bounds.join(", ")}`
          : "Operation complete",
      );
    } catch (error) {
      setOutput("");
      setMessage(`Error: ${error.message}`);
    }
  };

  const runRoute = () => {
    try {
      const collection = parseGeoJSON(input);
      const routes = collection.features.filter(
        (item) => item.geometry?.type === "LineString",
      );
      if (!routes.length)
        throw new Error("Add LineString features to analyze a route");
      const lengths = routes.map((route, index) => ({
        route: index + 1,
        length: length(route, { units: "kilometers" }),
      }));
      const gaps = [];
      routes.slice(1).forEach((route, index) => {
        const previous = routes[index].geometry.coordinates.at(-1);
        const next = route.geometry.coordinates[0];
        const gap = distance(point(previous), point(next), {
          units: "kilometers",
        });
        if (gap > Number(gapThreshold))
          gaps.push({ between: `${index + 1} and ${index + 2}`, gap });
      });
      setOutput(
        JSON.stringify(
          {
            totalLengthKm: lengths.reduce(
              (total, item) => total + item.length,
              0,
            ),
            segments: lengths,
            disconnectedGaps: gaps,
          },
          null,
          2,
        ),
      );
      setRouteData({ routes, gaps });
      setMessage(`${routes.length} route segments analyzed`);
    } catch (error) {
      setOutput("");
      setMessage(`Error: ${error.message}`);
    }
  };

  const convert = (kind) => {
    try {
      const collection =
        kind === "kml"
          ? parseKml(input)
          : kind === "wkt"
            ? featureCollection([feature(wellknown.parse(input))])
            : parseCsv(input);
      setOutput(JSON.stringify(collection, null, 2));
      setMessage(
        `${collection.features.length} feature${collection.features.length === 1 ? "" : "s"} converted`,
      );
    } catch (error) {
      setOutput("");
      setMessage(`Error: ${error.message}`);
    }
  };

  const convertTo = (kind) => {
    try {
      const collection = parseGeoJSON(input);
      if (kind === "kml") setOutput(toKml(collection));
      if (kind === "wkt")
        setOutput(
          collection.features
            .map((item) => wellknown.stringify(item.geometry))
            .join("\n"),
        );
      if (kind === "csv") setOutput(toCsv(collection));
      setMessage(`Converted to ${kind.toUpperCase()}`);
    } catch (error) {
      setOutput("");
      setMessage(`Error: ${error.message}`);
    }
  };

  const loadShapefile = async (event) => {
    const files = [...event.target.files];
    try {
      const shp = files.find((file) =>
        file.name.toLowerCase().endsWith(".shp"),
      );
      const dbf = files.find((file) =>
        file.name.toLowerCase().endsWith(".dbf"),
      );
      if (!shp)
        throw new Error(
          "Choose a .shp file, with an optional matching .dbf file",
        );
      const source = await shapefile.open(
        await shp.arrayBuffer(),
        dbf ? await dbf.arrayBuffer() : undefined,
      );
      const features = [];
      let item = await source.read();
      while (!item.done) {
        features.push(item.value);
        item = await source.read();
      }
      setOutput(JSON.stringify(featureCollection(features), null, 2));
      setMessage(`${features.length} shapefile features converted`);
    } catch (error) {
      setMessage(`Error: ${error.message}`);
    }
    event.target.value = "";
  };

  const download = () => {
    const blob = new Blob([output], {
      type: output.trimStart().startsWith("{")
        ? "application/geo+json"
        : "text/plain",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download =
      mode === "convert" ? "converted-output.txt" : "analysis-output.json";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div
      className={`tool-container advanced-tools ${isDraggingFile ? "dragging" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        if (event.currentTarget === event.target) setIsDraggingFile(false);
      }}
      onDrop={onDrop}
    >
      <h2>Advanced GIS Tools</h2>
      <p className="description">
        Geometry operations, route diagnostics, and file conversion.
      </p>
      <div className="advanced-file-drop">
        <span>Drop a GeoJSON or JSON file here, or</span>
        <button
          className="btn-secondary"
          onClick={() => geoJsonFileRef.current?.click()}
          type="button"
        >
          Choose GeoJSON file
        </button>
        <input
          ref={geoJsonFileRef}
          type="file"
          accept=".json,.geojson,application/json,application/geo+json"
          onChange={importGeoJSON}
          hidden
        />
      </div>
      <div className="analysis-tabs">
        <button
          className={mode === "geometry" ? "active" : ""}
          onClick={() => setMode("geometry")}
          type="button"
        >
          Geometry
        </button>
        <button
          className={mode === "route" ? "active" : ""}
          onClick={() => setMode("route")}
          type="button"
        >
          Routes
        </button>
        <button
          className={mode === "convert" ? "active" : ""}
          onClick={() => setMode("convert")}
          type="button"
        >
          Converters
        </button>
      </div>
      {mode === "geometry" && (
        <>
          <div className="form-group">
            <label htmlFor="geometry-operation">Operation</label>
            <select
              id="geometry-operation"
              value={operation}
              onChange={(event) => setOperation(event.target.value)}
            >
              <option value="bounds">Calculate bounds</option>
              <option value="buffer">Buffer geometry</option>
              <option value="simplify">Simplify lines</option>
              <option value="split">Split LineStrings into segments</option>
              <option value="merge">Merge features</option>
            </select>
          </div>
          {operation === "buffer" && (
            <div className="form-group">
              <label htmlFor="buffer-distance">Buffer distance (km)</label>
              <input
                id="buffer-distance"
                type="number"
                min="0"
                step="any"
                value={bufferDistance}
                onChange={(event) => setBufferDistance(event.target.value)}
              />
            </div>
          )}
          {operation === "simplify" && (
            <div className="form-group">
              <label htmlFor="simplify-tolerance">
                Simplification tolerance (degrees)
              </label>
              <input
                id="simplify-tolerance"
                type="number"
                min="0"
                step="any"
                value={tolerance}
                onChange={(event) => setTolerance(event.target.value)}
              />
            </div>
          )}
          <button className="btn-primary" onClick={runGeometry} type="button">
            Run geometry operation
          </button>
        </>
      )}
      {mode === "route" && (
        <>
          <div className="form-group">
            <label htmlFor="gap-threshold">Gap threshold (km)</label>
            <input
              id="gap-threshold"
              type="number"
              min="0"
              step="any"
              value={gapThreshold}
              onChange={(event) => setGapThreshold(event.target.value)}
            />
          </div>
          <button className="btn-primary" onClick={runRoute} type="button">
            Analyze route
          </button>
        </>
      )}
      {mode === "convert" && (
        <>
          <div className="button-group">
            <button
              className="btn-primary"
              onClick={() => convert("kml")}
              type="button"
            >
              KML to GeoJSON
            </button>
            <button
              className="btn-secondary"
              onClick={() => convert("wkt")}
              type="button"
            >
              WKT to GeoJSON
            </button>
            <button
              className="btn-secondary"
              onClick={() => convert("csv")}
              type="button"
            >
              CSV to GeoJSON
            </button>
            <button
              className="btn-secondary"
              onClick={() => fileRef.current?.click()}
              type="button"
            >
              Shapefile to GeoJSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".shp,.dbf"
              multiple
              onChange={loadShapefile}
              hidden
            />
          </div>
          <div className="button-group">
            <button
              className="btn-secondary"
              onClick={() => convertTo("kml")}
              type="button"
            >
              GeoJSON to KML
            </button>
            <button
              className="btn-secondary"
              onClick={() => convertTo("wkt")}
              type="button"
            >
              GeoJSON to WKT
            </button>
            <button
              className="btn-secondary"
              onClick={() => convertTo("csv")}
              type="button"
            >
              GeoJSON to CSV
            </button>
          </div>
        </>
      )}
      <div className="form-group">
        <label htmlFor="advanced-input">Input</label>
        <textarea
          id="advanced-input"
          rows="12"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={
            mode === "convert"
              ? "Paste GeoJSON, KML, WKT, or CSV depending on the selected action."
              : "Paste GeoJSON Feature, FeatureCollection, or geometry."
          }
        />
      </div>
      {mode === "route" && routeData && (
        <div className="route-map">
          <MapContainer
            center={[20, 0]}
            zoom={2}
            style={{ height: "360px", width: "100%" }}
          >
            <TileLayer
              attribution="&copy; OpenStreetMap contributors"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {routeData.routes.map((route, index) => (
              <Polyline
                key={index}
                positions={route.geometry.coordinates.map(
                  ([longitude, latitude]) => [latitude, longitude],
                )}
                pathOptions={{
                  color: routeData.gaps.some(
                    (gap) =>
                      gap.between === `${index} and ${index + 1}` ||
                      gap.between === `${index + 1} and ${index + 2}`,
                  )
                    ? "#ef4444"
                    : "#0b8f87",
                  weight: 5,
                }}
              />
            ))}
          </MapContainer>
        </div>
      )}
      {message && (
        <div
          className={message.startsWith("Error") ? "error-box" : "success-box"}
        >
          {message}
        </div>
      )}
      {output && (
        <>
          <div className="button-group output-actions">
            <button className="btn-secondary" onClick={download} type="button">
              Download output
            </button>
          </div>
          <div className="form-group">
            <label htmlFor="advanced-output">Output</label>
            <textarea id="advanced-output" rows="14" value={output} readOnly />
          </div>
        </>
      )}
    </div>
  );
}

export default AdvancedTools;
