// Development-time tool: builds the optional soundscape from the owner's raw files.
//
//   npm run sounds:make                       (reads .\temp\sound-effects and .\temp\background-music, writes public\sounds\)
//   npm run sounds:make -- --source <dir>     (a folder that holds the same two sub-folders)
//   npm run sounds:make -- --effects-only     (skip the long music encode)
//
// The raw files are only ever read. The output is small enough to commit; the raw folder is ignored by Git.
// Needs ffmpeg and ffprobe on the PATH. Nothing here is part of the shipped site.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const MiB = 1024 * 1024
/** Cloudflare Pages: 25 MiB per asset. */
export const PAGES_LIMIT = 25 * MiB

/** The owner's mapping. `target` is the average level (dBFS) of the trimmed sound, `ceiling` the highest allowed peak,
 * `floor` the level (dB) below which the start and end are cut (higher for very quiet sources, so their noise is not amplified). */
export const effects = [
  { source: 'book-closed-effect.mp3', out: 'book-close-1.mp3', target: -22, ceiling: -3 },
  { source: 'book-closed-effect-2.mp3', out: 'book-close-2.mp3', target: -22, ceiling: -3 },
  { source: 'button-click.wav', out: 'archive-click.mp3', target: -22, ceiling: -4 },
  // The general button sound: the owner's replacement (new-button-effect.wav, kept loose in temp/), not the earlier button-tap-click-effect.mp3.
  { source: 'new-button-effect.wav', dir: '.', out: 'button-tap.mp3', floor: -46, target: -23, ceiling: -3 },
  { source: 'paper-1.mp3', out: 'paper-1.mp3', floor: -46, target: -25, ceiling: -3 },
  { source: 'paper-2.wav', out: 'paper-2.mp3', target: -25, ceiling: -3 },
  { source: 'paper-3-most2.wav', out: 'paper-3.mp3', target: -25, ceiling: -3 },
  { source: 'paper-4-most1.mp3', out: 'paper-4.mp3', floor: -46, target: -25, ceiling: -3 },
]

/**
 * Whole tracks of the one-hour recording, cut inside the silences between them (seconds in the source).
 * Found with silencedetect (-45 dB, 0.4 s). Five consecutive tracks, about 22 minutes.
 */
export const music = {
  source: 'bg-music.mp3',
  out: 'jazz-loop.mp3',
  tracks: [[677.759, 936.654], [943.603, 1159.412], [1161.797, 1344.242], [1348.848, 1522.373], [1525.091, 2008.518]],
  /** Each cut keeps this much of the surrounding silence, so a track never starts or ends abruptly. */
  margin: 0.3,
  /** Every track is brought to this integrated loudness (LUFS) before joining, so none is louder than the others. */
  lufs: -20,
  bitrate: '112k',
}

/** Every file the app expects in public/sounds. */
export const allSoundFiles = [...effects.map(effect => effect.out), music.out]

const exec = async (cmd, args) => {
  try { return await run(cmd, args, { maxBuffer: 64 * MiB, windowsHide: true }) }
  catch (error) { throw new Error(`${cmd} failed: ${String(error.stderr || error.message).trim().split('\n').slice(-5).join(' | ')}`) }
}
async function probe(path) { return JSON.parse((await exec('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path])).stdout) }
const stderrOf = async args => (await exec('ffmpeg', ['-hide_banner', '-nostats', ...args])).stderr
const number = (text, pattern) => { const m = pattern.exec(text); return m ? Number(m[1]) : undefined }

const trim = (floor = -58) => `silenceremove=start_periods=1:start_threshold=${floor}dB:start_silence=0.004,areverse,`
  + `silenceremove=start_periods=1:start_threshold=${floor}dB:start_silence=0.03,areverse`

export async function buildEffect(input, output, spec) {
  // Step 1: trimmed copy (lossless), so levels and length are measured on the audible part only.
  const dir = await mkdtemp(join(tmpdir(), 'daymote-fx-'))
  const trimmed = join(dir, 'trimmed.wav')
  try {
    await exec('ffmpeg', ['-v', 'error', '-y', '-i', input, '-af', trim(spec.floor), trimmed])
    const text = await stderrOf(['-i', trimmed, '-af', 'volumedetect', '-f', 'null', '-'])
    const mean = number(text, /mean_volume: (-?[0-9.]+) dB/)
    const peak = number(text, /max_volume: (-?[0-9.]+) dB/)
    if (mean === undefined || peak === undefined) throw new Error('could not measure ' + input)
    // Bring the average to the target, but never let the peak pass the ceiling.
    const gain = Math.min(spec.target - mean, spec.ceiling - peak)
    const length = Number((await probe(trimmed)).format.duration)
    const fade = Math.min(0.12, length / 3)
    const fadeAt = Math.max(0, length - fade)
    await exec('ffmpeg', ['-v', 'error', '-y', '-i', trimmed, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${(10 ** (spec.ceiling / 20)).toFixed(3)}:level=disabled,afade=t=out:st=${fadeAt.toFixed(3)}:d=${fade.toFixed(3)}`,
      '-c:a', 'libmp3lame', '-q:a', '3', '-map_metadata', '-1', output])
    return { gain: Math.round(gain * 10) / 10, mean: Math.round(mean * 10) / 10, peak: Math.round(peak * 10) / 10 }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

export async function buildMusic(input, output, spec) {
  const loud = []
  for (const [start, end] of spec.tracks) {
    const text = await stderrOf(['-ss', String(start), '-to', String(end), '-i', input, '-af', 'ebur128', '-f', 'null', '-'])
    const match = /I:\s+(-?[\d.]+) LUFS/.exec(text.slice(text.lastIndexOf('Summary:')))
    loud.push(match ? Number(match[1]) : spec.lufs)
  }
  const parts = spec.tracks.map(([start, end], i) => {
    const from = Math.max(0, start - spec.margin)
    const gain = spec.lufs - loud[i]
    return `[0:a]atrim=start=${from.toFixed(3)}:end=${(end + spec.margin).toFixed(3)},asetpts=PTS-STARTPTS,volume=${gain.toFixed(2)}dB,afade=t=in:d=0.3,`
      + `afade=t=out:st=${(end - from + spec.margin - 0.3).toFixed(3)}:d=0.3[t${i}]`
  })
  const graph = `${parts.join(';')};${spec.tracks.map((_, i) => `[t${i}]`).join('')}concat=n=${spec.tracks.length}:v=0:a=1,alimiter=limit=0.89:level=disabled[out]`
  await exec('ffmpeg', ['-v', 'error', '-y', '-i', input, '-filter_complex', graph, '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', spec.bitrate, '-ar', '44100', '-ac', '2', '-map_metadata', '-1', output])
  return { loud }
}

export async function main(argv = process.argv.slice(2)) {
  const option = name => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : undefined }
  const source = resolve(option('--source') ?? join(root, 'temp'))
  const out = join(root, 'public/sounds')
  await mkdir(out, { recursive: true })
  const report = { effects: [], music: undefined }
  for (const spec of effects) {
    const input = join(source, spec.dir ?? 'sound-effects', spec.source)
    // The raw files are not kept in the repository. A source that is no longer there leaves its published file as it is.
    if (!existsSync(input)) { console.log(`${spec.source}: source not found, ${spec.out} left as it is`); continue }
    const output = join(out, spec.out)
    const level = await buildEffect(input, output, spec)
    const info = await probe(output)
    const row = { source: spec.source, output: spec.out, ...level, seconds: Math.round(Number(info.format.duration) * 1000) / 1000, bytes: (await stat(output)).size }
    report.effects.push(row)
    console.log(`${spec.source} -> ${spec.out}  ${row.seconds}s  ${row.bytes} B  gain ${row.gain} dB (was mean ${row.mean}, peak ${row.peak})`)
  }
  if (!argv.includes('--effects-only')) {
    const output = join(out, music.out)
    if (!existsSync(join(source, 'background-music', music.source))) { console.log(`${music.source}: source not found, ${music.out} left as it is`); return report }
    const result = await buildMusic(join(source, 'background-music', music.source), output, music)
    const info = await probe(output)
    const bytes = (await stat(output)).size
    report.music = { source: music.source, output: music.out, seconds: Number(info.format.duration), bytes, bitrate: music.bitrate, trackLufs: result.loud }
    console.log(`${music.source} -> ${music.out}  ${(report.music.seconds / 60).toFixed(2)} min  ${(bytes / MiB).toFixed(2)} MiB`)
    if (bytes >= PAGES_LIMIT) throw new Error('The music is over the Cloudflare Pages 25 MiB limit.')
  }
  return report
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('error: ' + error.message); process.exitCode = 1 })
}
