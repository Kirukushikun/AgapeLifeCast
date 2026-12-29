<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Online lyrics search via LRCLIB (https://lrclib.net) — free, no API key.
 * Lyrics there are community-submitted, so the editor always lets the user review them.
 */
class LyricsController extends Controller
{
    public function search(Request $request): JsonResponse
    {
        $q = trim((string) $request->validate(['q' => 'required|string|min:2|max:150'])['q']);

        try {
            $results = Cache::remember('lyrics:'.mb_strtolower($q), now()->addDay(), function () use ($q) {
                $response = Http::timeout(12)
                    ->withHeaders(['User-Agent' => 'LifeCast/1.0 (church presentation app)'])
                    ->get('https://lrclib.net/api/search', ['q' => $q]);

                $response->throw();

                return collect($response->json() ?? [])
                    ->filter(fn ($r) => ! ($r['instrumental'] ?? false) && trim((string) ($r['plainLyrics'] ?? '')) !== '')
                    // The same recording is often listed several times (album, single, deluxe…)
                    ->unique(fn ($r) => mb_strtolower(trim($r['trackName'] ?? '')).'|'.mb_strtolower(trim($r['artistName'] ?? '')))
                    ->take(25)
                    ->map(fn ($r) => [
                        'id'       => $r['id'],
                        'title'    => $r['trackName'] ?? '',
                        'artist'   => $r['artistName'] ?? '',
                        'album'    => $r['albumName'] ?? '',
                        'duration' => isset($r['duration']) ? (int) round($r['duration']) : null,
                        'lyrics'   => str_replace("\r\n", "\n", trim($r['plainLyrics'])),
                    ])
                    ->values()
                    ->all();
            });
        } catch (\Throwable $e) {
            report($e);

            return response()->json(['error' => 'Could not reach the lyrics service. Check the internet connection, or paste the lyrics instead.'], 502);
        }

        return response()->json(['results' => $results]);
    }
}
