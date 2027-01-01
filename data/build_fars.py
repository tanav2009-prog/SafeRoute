"""Run with the 2023 and 2024 NHTSA National CSV zip paths, in order."""
import csv
import io
import json
from pathlib import Path
import sys
from zipfile import ZipFile

points = []
for year, path in zip((2023, 2024), sys.argv[1:], strict=True):
    with ZipFile(path) as archive:
        name = next(n for n in archive.namelist() if n.lower().endswith("accident.csv"))
        with io.TextIOWrapper(archive.open(name), encoding="latin1") as stream:
            for row in csv.DictReader(stream):
                if int(row["YEAR"]) != year:
                    raise ValueError("Unexpected crash year")
                x, y = float(row["LONGITUD"]), float(row["LATITUDE"])
                # Include a margin beyond the comparison region.
                if -90.01 <= x <= -74.99 and 23.99 <= y <= 37.01:
                    points.append([
                        round(x, 5), round(y, 5), year, int(row["FATALS"]),
                        row["TWAY_ID"].strip(), row["LGT_CONDNAME"],
                        row["RELJCT2NAME"], row["WEATHERNAME"],
                    ])
Path(__file__).with_name("fars-2023-24.json").write_text(
    json.dumps(points, separators=(",", ":")).replace("],[", "],\n[") + "\n"
)
print(len(points), "fatal crash locations")
