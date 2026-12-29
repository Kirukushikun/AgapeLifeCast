<?php

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;
use Native\Desktop\Events\Contracts\DispatchableFromNative;

class OpenLiveOutput implements DispatchableFromNative
{
    use Dispatchable;

    /** The shell passes the pressed accelerator as the payload. */
    public function __construct(public string $key = '') {}
}
