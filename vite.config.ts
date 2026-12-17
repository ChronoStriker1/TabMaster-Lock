import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path, { join, resolve } from 'node:path'
import { defineConfig, Plugin } from 'vite'
import pluginExternal from 'vite-plugin-external'
import codegen from 'vite-plugin-codegen'

const minified = true
const sourcemap = process.env.SOURCEMAP === 'true'
const i18nDir = resolve(import.meta.dirname, 'src/i18n')

/**
 * Strips untranslated keys (identical to English strings.json) from bundled locale JSON files.
 * Keeps Crowdin source files untouched on disk while eliminating ~470 KB of duplicate English text.
 */
function stripUntranslatedLocales(): Plugin {
    let englishStrings: Record<string, string> | undefined

    return {
        name: 'strip-untranslated-locales',
        enforce: 'pre',
        load(id) {
            const cleanId = id.split('?', 1)[0]
            if (!cleanId.endsWith('.json')) return null

            const resolvedId = resolve(cleanId)
            if (path.dirname(resolvedId) !== i18nDir || path.basename(resolvedId) === 'strings.json') {
                return null
            }

            if (!englishStrings) {
                englishStrings = JSON.parse(readFileSync(join(i18nDir, 'strings.json'), 'utf-8'))
            }

            const localeStrings: Record<string, string> = JSON.parse(readFileSync(resolvedId, 'utf-8'))
            const translated: Record<string, string> = {}

            for (const [key, value] of Object.entries(localeStrings)) {
                if (value !== englishStrings![key]) {
                    translated[key] = value
                }
            }

            return JSON.stringify(translated)
        },
    }
}

function extractStrings(): Plugin {
    return {
        name: 'extract-translation-strings',
        apply: 'build',

        generateBundle(options, bundle) {
            if (minified === false) {
                const strings: Record<string, string> = {}
                const steamKeys = new Set()
                const chunks = Object.values(bundle).filter(file => file.type === 'chunk')

                const translationRegex = /(?<![A-Za-z\d_$])trans_string\(\s*(['"])(.*?)\1\s*,\s*(['"])(.*?)\3\s*\)/g

                const steamRegex =
                    /(?<![A-Za-z\d_$])trans_string\(\s*(['"])(.*?)\1\s*,\s*(['"])(.*?)\3\s*,\s*(?:true|1)\s*\)/g

                for (const chunk of chunks) {
                    for (const match of chunk.code.matchAll(steamRegex)) {
                        steamKeys.add(match[2])
                    }
                }

                for (const chunk of chunks) {
                    for (const match of chunk.code.matchAll(translationRegex)) {
                        const key = match[2]
                        const value = match[4]

                        if (!steamKeys.has(key)) {
                            strings[key] = value.replace(/\\(.)/g, '$1')
                        }
                    }
                }

                const outputPath = path.resolve('src/i18n/strings.json')

                mkdirSync(path.dirname(outputPath), {
                    recursive: true,
                })

                writeFileSync(outputPath, JSON.stringify(strings, null, 2))

                console.info(`Extracted ${Object.keys(strings).length} strings`)
            } else {
                console.info(`Minifying build, skipping extract strings`)
            }
        },
    }
}

const manifest = JSON.parse(readFileSync(join('.', 'plugin.json'), 'utf-8'))

export default defineConfig({
    define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
    },
    plugins: [
        stripUntranslatedLocales(),
        codegen(),
        pluginExternal({
            externals: {
                react: 'SP_REACT',
                'react-dom': 'SP_REACTDOM',
                'react/jsx-runtime': 'SP_JSX',
                '@decky/ui': 'DFL',
                '@decky/manifest': JSON.stringify(manifest),
            },
        }),
        extractStrings(),
    ],
    build: {
        // DEV Only
        minify: minified,
        lib: {
            entry: resolve(import.meta.dirname, 'src/index.tsx'),
            name: 'TabMaster',
            formats: ['es'],
            // the proper extensions will be added
            fileName: 'index',
        },
        sourcemap,
        rolldownOptions: {
            context: 'window',
            external: ['react', 'react-dom', '@decky/ui'],
            output: {
                dir: 'dist',
                format: 'esm',
                minify: minified,
                comments: false,
                sourcemapPathTransform: relativeSourcePath =>
                    relativeSourcePath.replace(/^\.\.\//, `decky://decky/plugin/${encodeURIComponent(manifest.name)}/`),
                exports: 'default',
            },
        },
    },
    resolve: {
        alias: {
            '@lib': resolve(import.meta.dirname, './src/lib'),
            '@state': resolve(import.meta.dirname, './src/state'),
            '@patches': resolve(import.meta.dirname, './src/patches'),
            '@hooks': resolve(import.meta.dirname, './src/hooks'),
            '@utils': resolve(import.meta.dirname, './src/utils'),
            '@localization': resolve(import.meta.dirname, './src/i18n'),
            '@types': resolve(import.meta.dirname, './src/types'),
        },
    },
})
