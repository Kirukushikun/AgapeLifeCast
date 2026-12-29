<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** Media is now served from /files (works in the desktop app); older rows point at /storage. */
    public function up(): void
    {
        DB::table('themes')
            ->where('bg_image_path', 'like', '/storage/%')
            ->update(['bg_image_path' => DB::raw("'/files/' || substr(bg_image_path, 10)")]);
    }

    public function down(): void
    {
        DB::table('themes')
            ->where('bg_image_path', 'like', '/files/%')
            ->update(['bg_image_path' => DB::raw("'/storage/' || substr(bg_image_path, 8)")]);
    }
};
