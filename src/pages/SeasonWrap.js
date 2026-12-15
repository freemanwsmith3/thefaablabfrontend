/**
 * The season is over: what the landing page becomes once bidding closes.
 *
 * Two jobs. Say plainly that FAABLab is done for the year, so a visitor is
 * not left reading an in-season page that will never update again. And make
 * the season worth coming back to: the figures are the reward people bid for,
 * and a closed season is the first time the whole set can be looked at at once.
 *
 * Highlights are computed in the browser from the week payloads rather than a
 * new endpoint, because the whole season is about 230KB and the alternative is
 * a backend deploy for numbers that are read once a year.
 */
import React, { useEffect, useMemo, useState } from 'react';
import styled from '@emotion/styled';
import { Link } from 'react-router-dom';
import SiteHeader from '../component/bid/SiteHeader';
import LeagueSetup from '../component/bid/LeagueSetup';
import { fetchCoverage, fetchWeek } from '../api/faabApi';
import { useLeague } from '../hooks/useLeague';
import { formatCount, formatDollars, toDollars } from '../lib/money';
import { color, radius, NAV_BREAKPOINT } from '../design/tokens';

const SEASON = 2026;

const Page = styled.div`
  min-height: 100vh;
  background: ${color.page};
  font-family: Barlow, system-ui, sans-serif;
  color: ${color.text};
  padding-bottom: 40px;
`;
const Wrap = styled.div`max-width: 1180px; margin: 0 auto; padding: ${(p) => p.pad || '14px'};`;
const Lede = styled.div`
  background: ${color.card};
  border: 2px solid ${color.brand};
  border-radius: ${radius.card};
  padding: 18px;
  display: grid;
  gap: 8px;
`;
const Big = styled.h1`
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  line-height: 1.15;
  color: ${color.brand};
`;
const Body = styled.p`
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.5;
  color: ${color.textMuted};
`;
const Eyebrow = styled.span`
  font-size: 11px; font-weight: 700; letter-spacing: .1em; color: ${color.label};
`;
const Totals = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
`;
const Tile = styled.div`
  background: ${color.tint};
  border: 1px solid ${color.tintBorder};
  border-radius: ${radius.control};
  padding: 12px;
  display: grid;
  gap: 3px;
`;
const TileValue = styled.span`font-size: 24px; font-weight: 700; color: ${(p) => p.tone || color.brand}; line-height: 1;`;
const Cards = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 12px;
`;
const Card = styled.div`
  background: ${color.card};
  border: 1px solid ${color.borderSoft};
  border-radius: ${radius.card};
  padding: 14px;
  display: grid;
  gap: 10px;
  align-content: start;
`;
const Row = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid ${color.divider};
  &:first-of-type { border-top: 0; padding-top: 0; }
`;
const Who = styled(Link)`
  font-size: 14px; font-weight: 700; color: ${color.brand};
  text-decoration: none; line-height: 1.2;
  &:hover { text-decoration: underline; }
`;
const Small = styled.span`display: block; font-size: 11px; font-weight: 600; color: ${color.label};`;
const Figure = styled.span`
  flex: none; font-size: 17px; font-weight: 700; color: ${(p) => p.tone || color.text};
  font-variant-numeric: tabular-nums;
`;
const WeekGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 8px;
`;
const WeekLink = styled(Link)`
  display: grid;
  gap: 2px;
  justify-items: center;
  padding: 12px 6px;
  background: ${color.card};
  border: 2px solid ${color.borderSoft};
  border-radius: ${radius.control};
  text-decoration: none;
  &:hover { border-color: ${color.brand}; }
`;
const WeekNo = styled.span`font-size: 17px; font-weight: 700; color: ${color.brand}; line-height: 1;`;
const Msg = styled.div`padding: 22px 4px; font-size: 14px; font-weight: 600; color: ${color.label};`;
const Coffee = styled.a`
  display: inline-block;
  margin-top: 4px;
  font-size: 13px; font-weight: 700; color: ${color.brand};
`;

/** One ranked list, rendered only when it has something to say. */
function Panel({ title, note, rows, empty }) {
  return (
    <Card>
      <div style={{ display: 'grid', gap: 2 }}>
        <Eyebrow>{title}</Eyebrow>
        {note && <Small>{note}</Small>}
      </div>
      {rows.length === 0 ? <Small>{empty}</Small> : rows.map((r) => (
        <Row key={r.key}>
          <div style={{ minWidth: 0 }}>
            <Who to={`/bids/${SEASON}/${r.week}`}>{r.name}</Who>
            <Small>{r.sub}</Small>
          </div>
          <Figure tone={r.tone}>{r.figure}</Figure>
        </Row>
      ))}
    </Card>
  );
}

export default function SeasonWrap() {
  const [league, setLeague] = useLeague();
  const [setupOpen, setSetupOpen] = useState(false);
  const [narrow, setNarrow] = useState(
    typeof window !== 'undefined' && window.innerWidth < NAV_BREAKPOINT
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [state, setState] = useState({ loading: true, error: null, weeks: [], rows: [] });

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < NAV_BREAKPOINT);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        const coverage = await fetchCoverage();
        const season = coverage.find((s) => s.season === SEASON);
        const weeks = season ? season.weeks : [];
        if (!weeks.length) {
          setState({ loading: false, error: null, weeks: [], rows: [] });
          return;
        }
        // One request per week, in parallel. A week that fails is skipped
        // rather than losing the whole page.
        const results = await Promise.all(
          weeks.map((w) =>
            fetchWeek(w, { season: SEASON, signal: ctrl.signal })
              .then((d) => ({ week: w, players: d.players }))
              .catch(() => ({ week: w, players: [] }))
          )
        );
        const rows = [];
        results.forEach(({ week, players }) =>
          players.forEach((p) => rows.push({ ...p, week }))
        );
        setState({ loading: false, error: null, weeks, rows });
      } catch (e) {
        if (e.name !== 'CanceledError') {
          setState({ loading: false, error: 'unavailable', weeks: [], rows: [] });
        }
      }
    })();
    return () => ctrl.abort();
  }, []);

  const { rows, weeks } = state;
  const budget = league.budget;

  const stats = useMemo(() => {
    const bids = rows.reduce((n, p) => n + (p.countAll || 0), 0);
    const names = new Set(rows.map((p) => p.name));

    const byWeek = {};
    rows.forEach((p) => { byWeek[p.week] = (byWeek[p.week] || 0) + (p.countAll || 0); });
    const busiest = Object.entries(byWeek).sort((a, b) => b[1] - a[1])[0];

    const rank = (list, n = 3) => list.slice(0, n);
    const label = (p) => `${p.identity || p.position} · Week ${p.week}`;

    const mostBid = rank(
      [...rows].sort((a, b) => (b.countAll || 0) - (a.countAll || 0))
    ).map((p) => ({
      key: `mb${p.week}-${p.id}`, week: p.week, name: p.name,
      sub: label(p), figure: formatCount(p.countAll || 0),
    }));

    const priciest = rank(
      rows.filter((p) => p.median != null).sort((a, b) => b.median - a.median)
    ).map((p) => ({
      key: `pr${p.week}-${p.id}`, week: p.week, name: p.name,
      sub: label(p), figure: formatDollars(p.median, budget),
    }));

    // The comparison only exists where a week has been ingested from Sleeper.
    const withBoth = rows.filter((p) => p.sleeper && p.median != null);
    const gaps = withBoth.map((p) => ({ ...p, gap: p.median - p.sleeper.pct }));

    const over = rank([...gaps].sort((a, b) => b.gap - a.gap)).map((p) => ({
      key: `ov${p.week}-${p.id}`, week: p.week, name: p.name,
      sub: `Week ${p.week} · ${formatDollars(p.median, budget)} bid · ${formatDollars(p.sleeper.pct, budget)} paid`,
      figure: `+${toDollars(p.gap, budget)}`, tone: color.winning,
    }));
    const under = rank([...gaps].sort((a, b) => a.gap - b.gap))
      .filter((p) => p.gap < 0)
      .map((p) => ({
        key: `un${p.week}-${p.id}`, week: p.week, name: p.name,
        sub: `Week ${p.week} · ${formatDollars(p.median, budget)} bid · ${formatDollars(p.sleeper.pct, budget)} paid`,
        figure: `−${toDollars(Math.abs(p.gap), budget)}`, tone: color.safe,
      }));

    return {
      bids, players: names.size,
      busiestWeek: busiest ? Number(busiest[0]) : null,
      busiestBids: busiest ? busiest[1] : 0,
      comparable: withBoth.length,
      mostBid, priciest, over, under,
    };
  }, [rows, budget]);

  return (
    <Page>
      <SiteHeader
        heading={`${SEASON} Season`}
        narrow={narrow}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpen((v) => !v)}
      />

      <Wrap pad="18px 14px 6px">
        <Lede>
          <Big>That's a wrap on {SEASON}.</Big>
          <Body>
            FAABLab is done for the year — bidding is closed. Everything the
            crowd bid is still here, week by week, and it stays up through the
            offseason. Thanks to everyone who put a number in.
          </Body>
          <Coffee href="https://ko-fi.com/faablab" target="_blank" rel="noopener noreferrer">
            ☕ FAABLab is free — buy me a coffee if it helped
          </Coffee>
        </Lede>
      </Wrap>

      {state.loading && <Wrap><Msg>Adding up the season…</Msg></Wrap>}
      {state.error && <Wrap><Msg>The season data is unavailable right now.</Msg></Wrap>}

      {!state.loading && !state.error && weeks.length > 0 && (
        <>
          <Wrap pad="8px 14px">
            <Totals>
              <Tile>
                <Eyebrow>BIDS PLACED</Eyebrow>
                <TileValue>{formatCount(stats.bids)}</TileValue>
              </Tile>
              <Tile>
                <Eyebrow>WEEKS COVERED</Eyebrow>
                <TileValue>{weeks.length}</TileValue>
              </Tile>
              <Tile>
                <Eyebrow>PLAYERS TRACKED</Eyebrow>
                <TileValue>{formatCount(stats.players)}</TileValue>
              </Tile>
              <Tile>
                <Eyebrow>BUSIEST WEEK</Eyebrow>
                <TileValue>{stats.busiestWeek ? `Week ${stats.busiestWeek}` : '—'}</TileValue>
                <Small>{formatCount(stats.busiestBids)} bids</Small>
              </Tile>
            </Totals>
          </Wrap>

          <Wrap pad="8px 14px">
            <LeagueSetup
              league={league}
              onChange={setLeague}
              open={setupOpen}
              onToggle={() => setSetupOpen((v) => !v)}
            />
          </Wrap>

          <Wrap pad="8px 14px">
            <Cards>
              <Panel
                title="MOST BID ON"
                note="Where the crowd showed up"
                rows={stats.mostBid}
                empty="No bids recorded."
              />
              <Panel
                title="PRICIEST TARGETS"
                note="Highest median bid of the season"
                rows={stats.priciest}
                empty="No bids recorded."
              />
              <Panel
                title="CROWD BID OVER"
                note="Crowd median above what Sleeper leagues paid"
                rows={stats.over}
                empty={
                  stats.comparable === 0
                    ? 'Needs Sleeper results for these weeks.'
                    : 'No player was bid over.'
                }
              />
              <Panel
                title="CROWD BID UNDER"
                note="Sleeper leagues paid more than the crowd expected"
                rows={stats.under}
                empty={
                  stats.comparable === 0
                    ? 'Needs Sleeper results for these weeks.'
                    : 'No player was bid under.'
                }
              />
            </Cards>
          </Wrap>

          <Wrap pad="14px">
            <div style={{ display: 'grid', gap: 8 }}>
              <Eyebrow>BROWSE EVERY WEEK</Eyebrow>
              <WeekGrid>
                {weeks.map((w) => (
                  <WeekLink key={w} to={`/bids/${SEASON}/${w}`}>
                    <WeekNo>{w}</WeekNo>
                    <Small>Week</Small>
                  </WeekLink>
                ))}
              </WeekGrid>
            </div>
          </Wrap>
        </>
      )}

      {!state.loading && !state.error && weeks.length === 0 && (
        <Wrap><Msg>No {SEASON} weeks are available yet.</Msg></Wrap>
      )}
    </Page>
  );
}
