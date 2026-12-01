# FitMatch

FitMatch is a 100% static shoe-size recommendation MVP built with HTML5,
CSS3, and modern JavaScript. It uses the local `shoes.json` database and
browser `localStorage` for a user's closet.

## Run locally

The app loads `shoes.json` with `fetch`, so serve the repository through a
local HTTP server rather than opening `index.html` with `file://`.

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Add or update shoes

Add a new object to the `shoes` array in `shoes.json` using this schema:

```json
{
  "id": "brand-model",
  "brand": "Brand",
  "model": "Model",
  "category": "running",
  "gender": "unisex",
  "length_offset": -0.5,
  "width_profile": "standard",
  "fit_notes": "Runs slightly short; secure heel.",
  "size_chart": [
    {
      "cm": 27.0,
      "mm": 270,
      "mondo": 270,
      "us_m": 9.0,
      "us_w": 10.5,
      "uk": 8.0,
      "eu": 42.5
    }
  ]
}
```

- `length_offset` is in half/full US-size units: negative values run short,
  positive values run long, and `0` is true-to-size.
- `width_profile` should be `narrow`, `standard`, or `wide`.
- `size_chart` rows should use numeric values and be ordered by ascending `cm`.
- `id` must be unique across the database.

Keep all entries in `shoes.json`; no backend or build step is required.
