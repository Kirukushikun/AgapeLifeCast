<?php

namespace App\Providers;

use App\Events\OpenLiveOutput;
use Native\Desktop\Contracts\ProvidesPhpIni;
use Native\Desktop\Facades\GlobalShortcut;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schema;
use Native\Desktop\Facades\Window;
use App\Models\User;

class NativeAppServiceProvider implements ProvidesPhpIni
{
    /**
     * Executed once the native application has been booted.
     */
    public function boot(): void
    {
        $this->seedFirstRun();

        Window::open('console')
            ->route('console.index')
            ->title('LifeCast')
            ->hideMenu()
            ->width(1400)
            ->height(900)
            ->rememberState();

        // Ctrl+Shift+L: send the Live output to the second display (or fullscreen here if there is only one).
        GlobalShortcut::key('CmdOrCtrl+Shift+L')
            ->event(OpenLiveOutput::class)
            ->register();
    }

    /**
     * A freshly installed app starts with an empty (already migrated) database:
     * create the default admin login, themes and starter songs once.
     */
    private function seedFirstRun(): void
    {
        try {
            if (Schema::hasTable('users') && User::count() === 0) {
                Artisan::call('db:seed', ['--force' => true]);
            }
        } catch (\Throwable $e) {
            report($e);
        }
    }

    public function phpIni(): array
    {
        // The embedded PHP defaults to 2M uploads / 8M posts, which rejects any video.
        return [
            'upload_max_filesize' => '1024M',
            'post_max_size'       => '1100M',
            'max_execution_time'  => '600',
            'max_input_time'      => '600',
            'memory_limit'        => '512M',
        ];
    }
}
