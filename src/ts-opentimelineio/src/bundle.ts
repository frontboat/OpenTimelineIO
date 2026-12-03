/*!
 * SPDX-License-Identifier: Apache-2.0
 * Copyright Contributors to the OpenTimelineIO project
 *
 * Adapted the OpenTimelineIO C++ bundle reader and writer for timeline-ts using Node.js file APIs and zip.js.
 */

import { basename, dirname, isAbsolute, join, resolve, win32 } from "node:path";
import {
    mkdirSync,
    rmSync,
    statSync,
    readFileSync,
    writeFileSync,
    copyFileSync,
    constants,
    openAsBlob,
} from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { BlobReader, TextReader, TextWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";
import {
    Timeline,
    SerializableObject,
    ExternalReference,
    MissingReference,
    ImageSequenceReference,
    type SchemaVersionMap,
} from "./schema.js";
import { ErrorStatus, Outcome, report } from "./errorStatus.js";

export const version = "1.0.0",
    version_file = "version.txt",
    timeline_file = "content.otio",
    media_dir = "media";
export enum MediaReferencePolicy {
    error_if_not_file,
    missing_if_not_file,
    all_missing,
}
export interface WriteOptions {
    relative_media_base_dir?: string;
    policy?: MediaReferencePolicy;
    indent?: number;
    target_schema_versions?: SchemaVersionMap;
}
export interface DirectoryReadOptions {
    absolute_media_reference_paths?: boolean;
}
export type ReadOptions =
    | { extract_path?: undefined; absolute_media_reference_paths?: false }
    | (DirectoryReadOptions & { extract_path: string });
export function file_from_url(url: string) {
    if (!/^file:\/\//i.test(url)) return url.includes("://") ? null : url;
    const rest = url.slice(7),
        slash = rest.indexOf("/");
    const host = slash < 0 ? rest : rest.slice(0, slash);
    const [pathname = ""] = (slash < 0 ? "" : rest.slice(slash)).split(/[?#]/, 1);
    const path = pathname.replace(/(?:%[a-f\d]{2})+/gi, (bytes) =>
        Buffer.from(bytes.replaceAll("%", ""), "hex").toString("utf8"),
    );
    let result = path;
    if (/^[a-z]:$/i.test(host)) result = host + path;
    else if (/^\/[a-z]:/i.test(path)) result = path.slice(1);
    else if (host && host.toLowerCase() !== "localhost") result = "//" + host + path;
    return result.replaceAll("\\", "/");
}
type Prepared = { json: string; files: Map<string, string> };
function prepare(input: Timeline, options: WriteOptions, status?: ErrorStatus): Prepared | null {
    const copy = input.clone(status);
    if (!copy) return null;
    const files = new Map<string, string>(),
        names = new Map<string, string>();
    const policy = options.policy ?? MediaReferencePolicy.error_if_not_file;
    function register(path: string) {
        const source = resolve(options.relative_media_base_dir ?? "", path);
        const name = basename(path),
            prev = names.get(name.toLowerCase());
        if (!name || name === "." || name === ".." || (prev && prev !== source)) {
            return report(status, Outcome.FILE_WRITE_FAILED, "conflicting media name: " + name);
        }
        names.set(name.toLowerCase(), source);
        files.set(media_dir + "/" + name, source);
        return true;
    }
    for (const clip of copy.find_clips()) {
        const refs = clip.media_references();
        for (const [key, ref] of Object.entries(refs)) {
            if (ref instanceof MissingReference) continue;
            let path: string | null = null,
                original: string | null = null;
            if (ref instanceof ExternalReference) {
                path = file_from_url(ref.target_url());
                original = ref.target_url();
                if (path !== null && policy !== MediaReferencePolicy.all_missing) {
                    if (!register(path)) return null;
                    ref.set_target_url(media_dir + "/" + basename(path));
                }
            } else if (ref instanceof ImageSequenceReference) {
                if (ref.frame_step() <= 0) {
                    report(status, Outcome.FILE_WRITE_FAILED, "non-positive frame step");
                    return null;
                }
                if (policy !== MediaReferencePolicy.all_missing) {
                    const count = ref.number_of_images_in_sequence();
                    if (!Number.isSafeInteger(count)) {
                        report(status, Outcome.FILE_WRITE_FAILED, "invalid image sequence length");
                        return null;
                    }
                    for (let i = 0; i < count; ++i) {
                        path = file_from_url(ref.target_url_for_image_number(i));
                        if (path !== null && !register(path)) return null;
                    }
                    ref.set_target_url_base(media_dir + "/");
                }
                original = file_from_url(ref.target_url_for_image_number(0));
            }
            if (path === null && policy === MediaReferencePolicy.error_if_not_file) {
                report(status, Outcome.FILE_WRITE_FAILED, "media reference is not a file: " + ref.name());
                return null;
            }
            if (policy === MediaReferencePolicy.all_missing || path === null) {
                const missing = new MissingReference(ref.name(), null, ref.metadata());
                missing.metadata().missing_reference_because =
                    "'" + MediaReferencePolicy[policy] + "' specified as the MediaReferencePolicy";
                if (original !== null) missing.metadata().original_target_url = original;
                refs[key] = missing;
            }
        }
        clip.set_media_references(refs, clip.active_media_reference_key(), status);
    }
    const json = copy.to_json_string(status, options.target_schema_versions, options.indent ?? 4);
    return json ? { json, files } : null;
}
export function dry_run(input: Timeline, options: WriteOptions = {}, status?: ErrorStatus) {
    const prepared = prepare(input, options, status);
    if (!prepared) return null;
    let bytes = Buffer.byteLength(prepared.json) + version.length;
    try {
        for (const file of prepared.files.values()) bytes += statSync(file).size;
        return bytes;
    } catch (e) {
        report(status, Outcome.FILE_OPEN_FAILED, String(e));
        return null;
    }
}
export function write_otiod(input: Timeline, path: string, options: WriteOptions = {}, status?: ErrorStatus) {
    const prepared = prepare(input, options, status);
    if (!prepared) return false;
    let created = false;
    try {
        mkdirSync(dirname(path), { recursive: true });
        mkdirSync(path);
        created = true;
        mkdirSync(join(path, media_dir));
        writeFileSync(join(path, version_file), version);
        writeFileSync(join(path, timeline_file), prepared.json);
        for (const [name, file] of prepared.files)
            copyFileSync(file, join(path, name), constants.COPYFILE_EXCL);
        return true;
    } catch (e) {
        if (created) rmSync(path, { recursive: true, force: true });
        return report(status, Outcome.FILE_WRITE_FAILED, String(e));
    }
}
function fileSink(handle: FileHandle) {
    return new WritableStream<Uint8Array>({
        async write(bytes) {
            // A write can consume only part of the buffer. Continue from the first unwritten byte.
            let offset = 0;
            while (offset < bytes.length) {
                const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset);
                if (!bytesWritten) throw new Error("Zero-byte file write");
                offset += bytesWritten;
            }
        },
    });
}
export async function write_otioz(
    input: Timeline,
    path: string,
    options: WriteOptions = {},
    status?: ErrorStatus,
) {
    const prepared = prepare(input, options, status);
    if (!prepared) return false;
    let handle: FileHandle | undefined;
    try {
        handle = await open(path, "wx");
        const zip = new ZipWriter(fileSink(handle), { useWebWorkers: false, zip64: true });
        await zip.add(version_file, new TextReader(version));
        await zip.add(timeline_file, new TextReader(prepared.json));
        for (const [name, file] of prepared.files) {
            await zip.add(name, new BlobReader(await openAsBlob(file)), { level: 0 });
        }
        await zip.close();
        return true;
    } catch (e) {
        if (handle) rmSync(path, { force: true });
        return report(status, Outcome.FILE_WRITE_FAILED, String(e));
    } finally {
        await handle?.close();
    }
}
function absoluteMedia(obj: SerializableObject | null, dir: string) {
    if (obj instanceof Timeline)
        for (const clip of obj.find_clips())
            for (const ref of Object.values(clip.media_references())) {
                if (ref instanceof ExternalReference && !isAbsolute(ref.target_url()))
                    ref.set_target_url(resolve(dir, ref.target_url()));
                if (ref instanceof ImageSequenceReference && !isAbsolute(ref.target_url_base()))
                    ref.set_target_url_base(resolve(dir, ref.target_url_base()) + "/");
            }
    return obj;
}
export function read_otiod(path: string, options: DirectoryReadOptions = {}, status?: ErrorStatus) {
    const obj = SerializableObject.from_json_file(join(path, timeline_file), status);
    return options.absolute_media_reference_paths ? absoluteMedia(obj, path) : obj;
}
export async function read_otioz(path: string, options: ReadOptions = {}, status?: ErrorStatus) {
    const dir = options.extract_path;
    if (options.absolute_media_reference_paths && !dir) {
        report(status, Outcome.FILE_OPEN_FAILED, "absolute media paths require an extraction directory");
        return null;
    }
    let created = false;
    try {
        const zip = new ZipReader(new BlobReader(await openAsBlob(path)), {
            useWebWorkers: false,
            checkSignature: true,
        });
        const entries = await zip.getEntries();
        const entry = entries.find((e) => e.filename === timeline_file);
        if (!entry || entry.directory) {
            report(status, Outcome.FILE_OPEN_FAILED, "missing " + timeline_file);
            return null;
        }
        const obj = SerializableObject.from_json_string(await entry.getData(new TextWriter()), status);
        if (!obj || dir === undefined) return obj;
        mkdirSync(dirname(dir), { recursive: true });
        mkdirSync(dir);
        created = true;
        for (const file of entries) {
            const name = file.filename.replaceAll("\\", "/");
            if (
                win32.parse(name).root ||
                name.includes("\0") ||
                name.split("/").some((p) => p === "..") ||
                file.symlink
            ) {
                throw new Error("Invalid bundle entry " + name);
            }
            const target = join(dir, name);
            if (file.directory) mkdirSync(target, { recursive: true });
            else {
                mkdirSync(dirname(target), { recursive: true });
                const handle = await open(target, "wx");
                try {
                    await file.getData(fileSink(handle));
                } finally {
                    await handle.close();
                }
            }
        }
        return options.absolute_media_reference_paths ? absoluteMedia(obj, dir) : obj;
    } catch (e) {
        if (created && dir !== undefined) rmSync(dir, { recursive: true, force: true });
        report(
            status,
            (e as NodeJS.ErrnoException).code === "EEXIST"
                ? Outcome.FILE_WRITE_FAILED
                : Outcome.FILE_OPEN_FAILED,
            String(e),
        );
        return null;
    }
}
