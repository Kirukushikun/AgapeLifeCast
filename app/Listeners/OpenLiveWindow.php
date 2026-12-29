<?php

namespace App\Listeners;

use App\Events\OpenLiveOutput;
use App\Support\LiveOutput;

class OpenLiveWindow
{
    public function handle(OpenLiveOutput $event): void
    {
        LiveOutput::open();
    }
}
