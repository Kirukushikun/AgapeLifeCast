<?php

namespace App\Http\Controllers\Console;

use App\Http\Controllers\Controller;
use App\Support\LiveOutput;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Desktop-app-only endpoints; harmless no-ops when running in a normal browser. */
class NativeController extends Controller
{
    public function displays(): JsonResponse
    {
        if (! LiveOutput::running()) {
            return response()->json(['native' => false, 'displays' => []]);
        }

        return response()->json(['native' => true, 'displays' => LiveOutput::displays()]);
    }

    public function selectDisplay(Request $request): JsonResponse
    {
        abort_unless(LiveOutput::running(), 404);

        $id = $request->validate(['id' => ['required']])['id'];
        LiveOutput::select($id);

        return response()->json(['displays' => LiveOutput::displays()]);
    }

    public function openLive(): JsonResponse
    {
        abort_unless(LiveOutput::running(), 404);

        LiveOutput::open();

        return response()->json(['ok' => true]);
    }

    public function closeLive(): JsonResponse
    {
        abort_unless(LiveOutput::running(), 404);

        LiveOutput::close();

        return response()->json(['ok' => true]);
    }
}
