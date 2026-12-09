import esbuild from "esbuild";
import { createRequire } from "module";
import path from "path";
import fs from "fs/promises";
import { kodactBinaryName, RELEASE_TARGETS, releaseBinaryName } from "./src/services/backend/cliLaunch";
import { checksumFileOf, sha256Of } from "./src/services/backend/bundledBinary";

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/**
 * `--target <platform>-<arch>` (e.g. `win32-x64`): the platform the VSIX is
 * for, as `vsce package --target` names it. The `kodact` binary copied into
 * resources/native-binary/ is that platform's, and a build that cannot find it
 * fails instead of warning, so a package never ships without a CLI or with
 * the build machine's. Without it, a local build is copied when there is one
 * (dev); otherwise the extension finds `kodact` on PATH or `kodact.kodactPath`.
 */
const targetArg = process.argv[process.argv.indexOf('--target') + 1];
const target = process.argv.includes('--target') && targetArg ? parseTarget(targetArg) : undefined;

/**
 * `--universal`: the one VSIX for Windows x64 and Linux x64. Each release
 * target's binary goes to resources/native-binaries/<target>/kodact[.exe], the
 * layout `findClaudeBinary` reads first; a target whose binary cannot be found
 * fails the build. They come from `KODACT_BIN_<TARGET>` (e.g.
 * `KODACT_BIN_WIN32_X64`) or `.kodact-cache/native-binaries/<target>/`.
 */
const universal = process.argv.includes('--universal');
const NATIVE_CACHE = path.resolve('.kodact-cache', 'native-binaries');

/** Where a target's `kodact` comes from: its env variable, else the cache. */
function releaseBinarySource(releaseTarget: string): string[] {
    const fromEnv = process.env[`KODACT_BIN_${releaseTarget.replace('-', '_').toUpperCase()}`];
    return [...(fromEnv ? [fromEnv] : []), path.join(NATIVE_CACHE, releaseTarget, releaseBinaryName(releaseTarget))];
}

/**
 * A single-platform build's `kodact`: `KODACT_BIN`, then (dev builds only) a
 * KodAct checkout next to this one, release build first.
 */
function localBinarySources(platform: string): string[] {
    const name = kodactBinaryName(platform);
    const fromEnv = process.env.KODACT_BIN ? [process.env.KODACT_BIN] : [];
    if (target) return [...fromEnv, ...releaseBinarySource(`${target.platform}-${target.arch}`)];
    return [...fromEnv, path.resolve('..', 'KodAct', 'target', 'release', name), path.resolve('..', 'KodAct', 'target', 'debug', name)];
}

async function firstExisting(candidates: string[]): Promise<string | undefined> {
    for (const candidate of candidates) {
        if (await fs.stat(candidate).then((st) => st.isFile(), () => false)) return candidate;
    }
    return undefined;
}

function parseTarget(value: string): { platform: string; arch: string } {
	const match = /^(win32|linux|darwin|alpine)-(x64|arm64)$/.exec(value);
	if (!match) {
		console.error(`[build] --target must be <platform>-<arch>, e.g. win32-x64 (got "${value}")`);
		process.exit(1);
	}
	return { platform: match[1] === 'alpine' ? 'linux' : match[1], arch: match[2] };
}

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
	name: 'esbuild-problem-matcher',

    setup(build: { onStart: (arg0: () => void) => void; onEnd: (arg0: (result: esbuild.BuildResult) => void) => void; }) {
        build.onStart(() => {
            console.log('[watch] build started');
        });
        build.onEnd((result) => {
            result.errors.forEach(({ text, location }) => {
                console.error(`✘ [ERROR] ${text}`);
                if (location) {
                    console.error(`    ${location.file}:${location.line}:${location.column}:`);
                }
            });
            console.log('[watch] build finished');
        });
	},
};


/**
 * Copy the `kodact` CLI to resources/native-binary/, so the extension runs
 * the CLI it was built with. Skipped when an identical-size copy is there.
 * @type {import('esbuild').Plugin}
 */
const copyNativeBinaryPlugin = {
    name: 'copy-native-binary',
    setup(build: { onEnd: (arg0: () => Promise<void>) => void; }) {
        build.onEnd(async () => {
            try {
                const platform = target?.platform ?? process.platform;
                const arch = target?.arch ?? process.arch;
                const candidates = localBinarySources(platform);
                const source = await firstExisting(candidates);
                if (!source) {
                    const message = `[build] no kodact binary for ${platform}-${arch} (tried ${candidates.join(', ')})`;
                    if (target) {
                        console.error(`${message}. Set KODACT_BIN to the ${platform}-${arch} build.`);
                        process.exit(1);
                    }
                    console.warn(`${message}; the extension will use kodact.kodactPath or kodact on PATH.`);
                    return;
                }
                const binaryDir = path.resolve('resources', 'native-binary');
                const name = kodactBinaryName(platform);
                // Only this platform's CLI: a leftover from another build must not ride along.
                for (const entry of await fs.readdir(binaryDir).catch(() => [] as string[])) {
                    if (entry !== name && entry !== `${name}.sha256`) await fs.rm(path.join(binaryDir, entry), { recursive: true, force: true });
                }
                await copyBinary(source, path.join(binaryDir, name));
            } catch (err: any) {
                if (target) {
                    console.error('[build] copy-native-binary failed:', err?.message || err);
                    process.exit(1);
                }
                console.warn('[build] copy-native-binary failed:', err?.message || err);
            }
        });
    },
};

/**
 * Ship the built-in 7-Zip (src/services/backend/sevenZip.ts): `7zz.wasm`,
 * unmodified, with its LGPL and unRAR license texts, in dist/7z-wasm/.
 */
const copySevenZipPlugin = {
    name: 'copy-7z-wasm',
    setup(build: esbuild.PluginBuild) {
        build.onEnd(async () => {
            const source = path.dirname(createRequire(path.resolve('package.json')).resolve('7z-wasm/package.json'));
            const target = path.resolve('dist', '7z-wasm');
            await fs.mkdir(target, { recursive: true });
            for (const name of ['7zz.wasm', 'License.txt', 'unRarLicense.txt']) {
                await fs.copyFile(path.join(source, name), path.join(target, name));
            }
        });
    },
};

/**
 * Copy `source` to `destination` unless the same bytes are there, and write
 * `<destination>.sha256`, which the extension checks the binary against when
 * it activates (bundledBinary.ts).
 */
async function copyBinary(source: string, destination: string): Promise<void> {
    const sum = await sha256Of(source);
    const there = await fs.stat(destination).then(() => sha256Of(destination), () => undefined);
    if (there !== sum) {
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.copyFile(source, destination);
        await fs.chmod(destination, 0o755);
        console.log(`[build] Copied ${path.relative(process.cwd(), source)} -> ${path.relative(process.cwd(), destination)}`);
    }
    await fs.writeFile(checksumFileOf(destination), `${sum}  ${path.basename(destination)}\n`);
}

/**
 * The release build's binaries: every `RELEASE_TARGETS` entry, and nothing
 * else in native-binaries/.
 * @type {import('esbuild').Plugin}
 */
const copyUniversalBinariesPlugin = {
    name: 'copy-universal-binaries',
    setup(build: { onEnd: (arg0: () => Promise<void>) => void; }) {
        build.onEnd(async () => {
            const root = path.resolve('resources', 'native-binaries');
            const missing: string[] = [];
            for (const releaseTarget of RELEASE_TARGETS) {
                const source = await firstExisting(releaseBinarySource(releaseTarget));
                if (!source) {
                    missing.push(releaseTarget);
                    continue;
                }
                await copyBinary(source, path.join(root, releaseTarget, releaseBinaryName(releaseTarget)));
            }
            if (missing.length) {
                console.error(`[build] no kodact binary for ${missing.join(', ')}. Set KODACT_BIN_<TARGET> or put it in .kodact-cache/native-binaries/<target>/.`);
                process.exit(1);
            }
            // Only the release targets: a stray directory would ship as dead weight.
            for (const entry of await fs.readdir(root)) {
                if (!(RELEASE_TARGETS as readonly string[]).includes(entry)) await fs.rm(path.join(root, entry), { recursive: true, force: true });
            }
        });
    },
};

async function main() {
	const ctx = await esbuild.context({
		entryPoints: [
			'src/extension.ts'
		],
		bundle: true,
		format: 'cjs',
		minify: production,
		sourcemap: !production,
		sourcesContent: false,
		// Hardening (production only): strip all comments/license banners from the
		// bundle and drop `debugger` statements. This removes the explanatory
		// source comments and shrinks the readable surface. We do NOT mangle
		// property names: the webview<->host message protocol and VS Code
		// contribution shapes rely on exact key names, so renaming them would
		// break the extension.
		legalComments: production ? 'none' : 'eof',
		drop: production ? ['debugger'] : [],
		platform: 'node',
    outfile: 'dist/extension.cjs',
		external: ['vscode'],
		// `import.meta.url` has no meaning in CJS, so esbuild substitutes an empty
		// object and `import.meta.url` comes out `undefined`. The Agent SDK is ESM
		// and calls `createRequire(import.meta.url)` at module scope, so bundling it
		// this way silently produced `createRequire(undefined)` -- which throws, and
		// takes the rest of that module's initialisation down with it.
		//
		// What that looked like from the outside: every `query()` died on
		// `Cannot read properties of undefined (reading 'propagation')`, because the
		// OpenTelemetry namespace the SDK vendors is bound in the module whose
		// init never finished. The session list died on `hs is not a function` and
		// on the `createRequire` message itself. Three unrelated-looking failures,
		// one missing define -- and none of them reproduce outside a bundle, which
		// is why the specs never saw it.
		banner: { js: 'const __kodactImportMetaUrl = require("url").pathToFileURL(__filename).href;' },
		define: { 'import.meta.url': '__kodactImportMetaUrl' },
		logLevel: 'silent',
		plugins: [
			/* add to the end of plugins array */
			esbuildProblemMatcherPlugin,
			universal ? copyUniversalBinariesPlugin : copyNativeBinaryPlugin,
			copySevenZipPlugin,
		],
	});
	if (watch) {
		await ctx.watch();
	} else {
		await ctx.rebuild();
		await ctx.dispose();
	}
}

main().catch(e => {
	console.error(e);
	process.exit(1);
});
