import { NextResponse } from 'next/server';
import { readJsonRequestBody } from '../../../../../utils/requestBody';
import { getCurrentSession } from '../../../../../utils/auth';
import { rateLimit, rateLimitResponse } from '../../../../../lib/apiSecurity';
import {
  isValidLibraryName,
  validateLibraryInstallUrl,
} from '../../../../../simulation/microcontrollers/arduino/missingLibraries';
import {
  compilerRunnerConfig,
  installLibraryRemotely,
} from '../../../../../simulation/microcontrollers/core/remoteCompiler';
import { ToolchainValidationError } from '../../../../../simulation/microcontrollers/core/FirmwareToolchainRegistry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json(
        { error: 'Authentication required to install Arduino libraries.' },
        { status: 401 }
      );
    }

    if (process.env.NODE_ENV !== 'development') {
      return NextResponse.json({ ok: false, error: 'Only preinstalled libraries are available in this deployment.' }, { status: 403 });
    }

    const retry = rateLimit('mcu-lib-install', session.user.id, 10);
    if (retry) return rateLimitResponse(retry);

    const parsed = await readJsonRequestBody(request, 16 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object') {
      return NextResponse.json(
        { error: parsed.ok ? 'Invalid JSON body.' : parsed.error },
        { status: parsed.ok ? 400 : parsed.status }
      );
    }

    const body = parsed.value as { name?: unknown; url?: unknown };
    const rawName = typeof body.name === 'string' ? body.name.trim() : '';
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';

    const config = compilerRunnerConfig();

    if (rawUrl) {
      const checked = validateLibraryInstallUrl(rawUrl);
      if (!checked.ok) {
        return NextResponse.json({ ok: false, error: checked.error }, { status: 400 });
      }
      const install = await installLibraryRemotely(config, {
        url: checked.url,
        name: rawName && isValidLibraryName(rawName) ? rawName : checked.suggestedName,
      });
      if (!install.ok) {
        return NextResponse.json({ ok: false, error: install.error }, { status: install.status });
      }
      return NextResponse.json(
        {
          ok: true,
          libraryName: install.libraryName ?? checked.suggestedName,
          message: install.message ?? `Installed ${checked.suggestedName}.`,
        },
        { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    if (!isValidLibraryName(rawName)) {
      return NextResponse.json(
        { ok: false, error: 'Enter a valid Arduino library name or HTTPS URL.' },
        { status: 400 }
      );
    }

    const install = await installLibraryRemotely(config, { name: rawName });
    if (!install.ok) {
      return NextResponse.json({ ok: false, error: install.error }, { status: install.status });
    }
    return NextResponse.json(
      {
        ok: true,
        libraryName: install.libraryName ?? rawName,
        message: install.message ?? `Installed "${rawName}".`,
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    if (err instanceof ToolchainValidationError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { ok: false, error: 'Could not install library. Please try again.' },
      { status: 500 }
    );
  }
}
