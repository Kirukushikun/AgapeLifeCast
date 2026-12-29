<?php

namespace App\Support;

use Native\Desktop\Facades\Screen;
use Native\Desktop\Facades\Settings;
use Native\Desktop\Facades\Window;

/**
 * Opens the Live output window on the monitor the operator picked
 * (default: the first non-primary display, i.e. the projector).
 */
class LiveOutput
{
    public static function running(): bool
    {
        return (bool) config('nativephp-internal.running');
    }

    /** @return array<int, array{id:mixed,label:string,width:int,height:int,primary:bool,selected:bool}> */
    public static function displays(): array
    {
        $primaryId = Screen::primary()['id'] ?? null;
        $target = self::target()['id'] ?? null;

        return collect(Screen::displays())->values()->map(fn ($d, $i) => [
            'id'       => $d['id'],
            'label'    => 'Display '.($i + 1),
            'width'    => (int) $d['bounds']['width'],
            'height'   => (int) $d['bounds']['height'],
            'primary'  => $d['id'] === $primaryId,
            'selected' => $d['id'] === $target,
        ])->all();
    }

    public static function select(mixed $id): void
    {
        Settings::set('live_display', $id);
    }

    public static function open(): void
    {
        $bounds = self::target()['bounds'];

        Window::close('live');

        Window::open('live')
            ->route('live')
            ->title('LifeCast Live')
            ->position($bounds['x'], $bounds['y'])
            ->width($bounds['width'])
            ->height($bounds['height'])
            ->frameless()
            ->fullscreen()
            ->hideMenu();
    }

    public static function close(): void
    {
        Window::close('live');
    }

    /** The saved display if it is still connected, otherwise the first secondary one, otherwise the primary. */
    private static function target(): array
    {
        $displays = collect(Screen::displays());
        $primary = Screen::primary();
        $saved = Settings::get('live_display');

        return $displays->first(fn ($d) => $saved !== null && $d['id'] === $saved)
            ?? $displays->first(fn ($d) => $d['id'] !== ($primary['id'] ?? null))
            ?? $primary;
    }
}
