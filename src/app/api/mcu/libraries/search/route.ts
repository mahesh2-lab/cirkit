import { NextResponse } from 'next/server';
import { getCurrentSession } from '../../../../../utils/auth';
import { rateLimit, rateLimitResponse } from '../../../../../lib/apiSecurity';
import {
  isLibraryPreinstalled,
  matchCatalogLibraries,
  type LibrarySearchCandidate,
} from '../../../../../simulation/microcontrollers/arduino/missingLibraries';
import {
  compilerRunnerConfig,
  searchLibrariesRemotely,
} from '../../../../../simulation/microcontrollers/core/remoteCompiler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request): Promise<NextResponse> {
  const session = await getCurrentSession();
  if (!session) {
    return NextResponse.json(
      { error: 'Authentication required to search Arduino libraries.' },
      { status: 401 }
    );
  }

  const retry = rateLimit('mcu-lib-search', session.user.id, 30);
  if (retry) return rateLimitResponse(retry);

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get('q') ?? '').trim();
  const boardId = (searchParams.get('boardId') ?? '').trim() || undefined;

  if (!query || query.length > 80 || !/^[A-Za-z0-9 _./-]+$/.test(query)) {
    return NextResponse.json({ results: [], source: 'catalog' }, { status: 200 });
  }

  const catalogMatches = matchCatalogLibraries(query, boardId);
  const seen = new Set(catalogMatches.map((item) => item.name.toLowerCase()));
  const merged: LibrarySearchCandidate[] = [...catalogMatches];

  let runnerSearched = false;
  try {
    if (process.env.NODE_ENV !== 'development') {
      return NextResponse.json({ results: merged.filter(item => item.preinstalled).slice(0, 15), source: 'catalog' }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const config = compilerRunnerConfig();
    const remoteResults = await searchLibrariesRemotely(config, query);
    runnerSearched = remoteResults.length > 0;
    const headerLower = query.toLowerCase();

    // Sort remote results so exact header matches appear first.
    const sorted = [...remoteResults].sort((a, b) => {
      const aExact = (a.includes ?? [a.include]).some((h) => h.toLowerCase() === headerLower) ? 0 : 1;
      const bExact = (b.includes ?? [b.include]).some((h) => h.toLowerCase() === headerLower) ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      const aName = a.name.toLowerCase().replace(/[_-]+/g, ' ');
      const bName = b.name.toLowerCase().replace(/[_-]+/g, ' ');
      const qStem = headerLower.replace(/\.(h|hpp)$/i, '').replace(/[_-]+/g, ' ');
      return (aName === qStem ? 0 : 1) - (bName === qStem ? 0 : 1);
    });

    for (const lib of sorted) {
      const key = lib.name.toLowerCase();
      if (!lib.name || seen.has(key)) continue;
      seen.add(key);
      merged.push({
        name: lib.name,
        include: lib.include,
        description: lib.description,
        author: lib.author,
        version: lib.version,
        website: lib.website,
        source: 'index',
        preinstalled: isLibraryPreinstalled(lib.name, boardId),
      });
    }
  } catch {
    // Runner unavailable: fall back gracefully to catalog matches.
  }

  return NextResponse.json(
    { results: merged.slice(0, 15), source: runnerSearched ? 'index' : 'catalog' },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
  );
}
