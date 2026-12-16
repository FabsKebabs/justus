import getpass
import json
import os
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
ANIME_MEDIA_CACHE = {}
ACCESS_TOKEN = os.environ.get("TMDB_API_READ_ACCESS_TOKEN", "").strip()
API_KEY = os.environ.get("TMDB_API_KEY", "").strip()
if not ACCESS_TOKEN and not API_KEY:
    ACCESS_TOKEN = getpass.getpass("TMDB API Read Access Token (input hidden): ").strip()
if not ACCESS_TOKEN and not API_KEY:
    raise SystemExit("A TMDB API Read Access Token or API key is required to start WeFlix.")


class WeFlixHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        request_path = urlsplit(self.path)
        if request_path.path == "/api/tmdb":
            self.handle_tmdb(parse_qs(request_path.query))
            return
        if request_path.path == "/api/anime":
            self.handle_anime(parse_qs(request_path.query))
            return
        anime_seasons = re.fullmatch(r"/api/anime/(\d+)/seasons", request_path.path)
        if anime_seasons:
            self.handle_anime_seasons(int(anime_seasons.group(1)))
            return
        tv_seasons = re.fullmatch(r"/api/tv/(\d+)/seasons", request_path.path)
        if tv_seasons:
            self.handle_tv_details(int(tv_seasons.group(1)))
            return
        tv_episodes = re.fullmatch(r"/api/tv/(\d+)/season/(\d+)", request_path.path)
        if tv_episodes:
            self.handle_tv_details(int(tv_episodes.group(1)), int(tv_episodes.group(2)))
            return
        # clean addresses (/movies, /tv/page/2, /room/ABC123…) aren't files: serve the app, like
        # 404.html does on GitHub Pages
        if not request_path.path.startswith("/api/") and not (ROOT / request_path.path.lstrip("/")).exists():
            self.path = "/index.html" + ("?" + request_path.query if request_path.query else "")
        super().do_GET()

    def fetch_tmdb(self, endpoint):
        params = {"language": "en-US"}
        if API_KEY and not ACCESS_TOKEN:
            params["api_key"] = API_KEY
        request = Request(
            "https://api.themoviedb.org/3/" + endpoint + "?" + urlencode(params),
            headers={
                "Accept": "application/json",
                "User-Agent": "WeFlix/1.0",
                **({"Authorization": "Bearer " + ACCESS_TOKEN} if ACCESS_TOKEN else {}),
            },
        )
        try:
            with urlopen(request, timeout=15) as response:
                return json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            status = error.code if error.code in {401, 403, 404, 429} else 502
            message = "TMDB rejected the configured credentials." if status in {401, 403} else "TMDB could not complete the request."
            self.send_json(status, {"error": message})
        except (URLError, TimeoutError, json.JSONDecodeError):
            self.send_json(502, {"error": "TMDB is temporarily unavailable."})
        return None

    def handle_tv_details(self, show_id, season_number=None):
        if show_id < 1 or (season_number is not None and season_number < 1):
            self.send_json(400, {"error": "Show, season, and episode IDs must be positive."})
            return
        endpoint = f"tv/{show_id}" if season_number is None else f"tv/{show_id}/season/{season_number}"
        payload = self.fetch_tmdb(endpoint)
        if payload is None:
            return
        if season_number is None:
            seasons = [
                {"season_number": item.get("season_number"), "name": item.get("name"), "episode_count": item.get("episode_count", 0)}
                for item in payload.get("seasons", [])
                if isinstance(item.get("season_number"), int) and item["season_number"] > 0
            ]
            self.send_json(200, {"seasons": seasons})
            return
        episodes = [
            {
                "episode_number": item.get("episode_number"),
                "name": item.get("name") or "Episode " + str(item.get("episode_number", "")),
                "runtime": item.get("runtime"),
                "overview": item.get("overview") or "",
                "still_path": item.get("still_path"),
            }
            for item in payload.get("episodes", [])
            if isinstance(item.get("episode_number"), int) and item["episode_number"] > 0
        ]
        self.send_json(200, {"episodes": episodes})

    def handle_tmdb(self, params):
        media_type = params.get("type", [""])[0]
        if media_type not in {"movie", "tv"}:
            self.send_json(400, {"error": "Type must be movie or tv."})
            return

        try:
            page = int(params.get("page", ["1"])[0])
        except ValueError:
            page = 1
        page = min(max(page, 1), 500)
        query = params.get("query", [""])[0].strip()[:120]
        endpoint = f"search/{media_type}" if query else f"{media_type}/popular"
        tmdb_params = {"page": page, "language": "en-US"}
        if API_KEY and not ACCESS_TOKEN:
            tmdb_params["api_key"] = API_KEY
        if query:
            tmdb_params.update({"query": query, "include_adult": "false"})
        request = Request(
            "https://api.themoviedb.org/3/" + endpoint + "?" + urlencode(tmdb_params),
            headers={
                "Accept": "application/json",
                "User-Agent": "WeFlix/1.0",
                **({"Authorization": "Bearer " + ACCESS_TOKEN} if ACCESS_TOKEN else {}),
            },
        )

        try:
            with urlopen(request, timeout=15) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            if error.code in {401, 403}:
                self.send_json(error.code, {"error": "TMDB rejected the API key."})
            elif error.code == 429:
                self.send_json(429, {"error": "TMDB rate limit reached. Try again shortly."})
            else:
                self.send_json(502, {"error": "TMDB could not complete the request."})
            return
        except (URLError, TimeoutError, json.JSONDecodeError):
            self.send_json(502, {"error": "TMDB is temporarily unavailable."})
            return

        results = []
        for item in payload.get("results", []):
            title = item.get("title") or item.get("name")
            if not title or not isinstance(item.get("id"), int) or item.get("adult"):
                continue
            release_date = item.get("release_date") or item.get("first_air_date") or ""
            results.append({
                "id": item["id"],
                "title": title,
                "year": release_date[:4],
                "poster_path": item.get("poster_path"),
                "backdrop_path": item.get("backdrop_path"),
            })

        self.send_json(200, {
            "page": payload.get("page", page),
            "total_pages": payload.get("total_pages", 1),
            "total_results": payload.get("total_results", len(results)),
            "results": results,
        })

    def handle_anime(self, params):
        try:
            page = int(params.get("page", ["1"])[0])
        except ValueError:
            page = 1
        page = min(max(page, 1), 500)
        search = params.get("query", [""])[0].strip()[:120]
        graphql_query = """query ($page: Int, $perPage: Int, $search: String) {
          Page(page: $page, perPage: $perPage) {
            pageInfo { currentPage lastPage total }
            media(type: ANIME, sort: POPULARITY_DESC, search: $search, isAdult: false) {
              id
              title { english romaji }
              coverImage { large }
              bannerImage
              startDate { year }
              genres
              episodes
            }
          }
        }"""
        body = json.dumps({
            "query": graphql_query,
            "variables": {"page": page, "perPage": 20, "search": search or None},
        }).encode("utf-8")
        request = Request(
            "https://graphql.anilist.co",
            data=body,
            headers={
                "Accept": "application/json",
                "Content-Type": "application/json",
                "User-Agent": "WeFlix/1.0",
            },
            method="POST",
        )

        try:
            with urlopen(request, timeout=20) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError):
            self.send_json(502, {"error": "AniList is temporarily unavailable."})
            return

        page_data = payload.get("data", {}).get("Page", {})
        page_info = page_data.get("pageInfo", {})
        results = []
        for item in page_data.get("media", []):
            title = item.get("title", {}).get("english") or item.get("title", {}).get("romaji")
            if not title or not isinstance(item.get("id"), int):
                continue
            results.append({
                "id": item["id"],
                "title": title,
                "year": str(item.get("startDate", {}).get("year") or "Year unknown"),
                "poster_path": item.get("coverImage", {}).get("large"),
                "backdrop_path": item.get("bannerImage"),
                "genre": (item.get("genres") or ["Anime"])[0],
                "episodes": item.get("episodes"),
            })

        self.send_json(200, {
            "page": page_info.get("currentPage", page),
            "total_pages": page_info.get("lastPage", 1),
            "total_results": page_info.get("total", len(results)),
            "results": results,
        })

    def fetch_anime_media(self, media_id):
        if media_id in ANIME_MEDIA_CACHE:
            return ANIME_MEDIA_CACHE[media_id]
        graphql_query = """query ($id: Int) {
          Media(id: $id, type: ANIME) {
            id
            format
            episodes
            title { english romaji }
            coverImage { large }
            startDate { year }
            relations {
              edges {
                relationType
                node {
                  id type format episodes
                  title { english romaji }
                  coverImage { large }
                  startDate { year }
                }
              }
            }
          }
        }"""
        body = json.dumps({"query": graphql_query, "variables": {"id": media_id}}).encode("utf-8")
        request = Request(
            "https://graphql.anilist.co",
            data=body,
            headers={"Accept": "application/json", "Content-Type": "application/json", "User-Agent": "WeFlix/1.0"},
            method="POST",
        )
        try:
            with urlopen(request, timeout=20) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError):
            self.send_json(502, {"error": "AniList season data is temporarily unavailable."})
            return None
        media = payload.get("data", {}).get("Media")
        if not media:
            self.send_json(404, {"error": "Anime season data was not found."})
            return None
        ANIME_MEDIA_CACHE[media_id] = media
        return media

    @staticmethod
    def anime_season_record(media):
        title_data = media.get("title", {})
        return {
            "id": media.get("id"),
            "title": title_data.get("english") or title_data.get("romaji") or "Anime season",
            "episodes": media.get("episodes"),
            "year": media.get("startDate", {}).get("year"),
            "poster_path": media.get("coverImage", {}).get("large"),
        }

    def handle_anime_seasons(self, media_id):
        seasons = {}
        pending = [media_id]
        visited = set()
        while pending and len(visited) < 20:
            current_id = pending.pop(0)
            if current_id in visited:
                continue
            visited.add(current_id)
            media = self.fetch_anime_media(current_id)
            if media is None:
                return
            record = self.anime_season_record(media)
            seasons[record["id"]] = record
            for edge in media.get("relations", {}).get("edges", []):
                node = edge.get("node") or {}
                if (
                    edge.get("relationType") in {"PREQUEL", "SEQUEL"}
                    and node.get("type") == "ANIME"
                    and node.get("format") in {"TV", "TV_SHORT", "ONA"}
                    and isinstance(node.get("id"), int)
                ):
                    seasons[node["id"]] = self.anime_season_record(node)
                    if node["id"] not in visited:
                        pending.append(node["id"])

        ordered = sorted(seasons.values(), key=lambda item: (item.get("year") or 9999, item["id"]))
        self.send_json(200, {"seasons": ordered})

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), WeFlixHandler)
    print(f"WeFlix running at http://127.0.0.1:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()