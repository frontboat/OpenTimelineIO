// Check the declarations through the public package imports.
import {
  Clip,
  Color,
  CORE_VERSION_MAP,
  isCoreRelease,
  bundle,
} from "timeline-ts";
import {
  ErrorStatus,
  IsDropFrameRate,
  RationalTime,
} from "timeline-ts/opentime";

declare const time: RationalTime;
const status = { outcome: ErrorStatus.Outcome.OK, details: "" };
for (const method of ["to_timecode", "to_nearest_timecode"] as const) {
  time[method](status);
  time[method](24, IsDropFrameRate.InferFromRate, status);
  // @ts-expect-error The status-only overload accepts one argument.
  time[method](status, undefined, status);
}

class Take extends Clip {
  take() {
    return 1;
  }
}
const clone: Take | null = new Take().clone();
clone?.take();
// @ts-expect-error Built-in schema descriptor members are read-only.
Clip.Schema.version = 1;
// @ts-expect-error The schema name is also fixed.
Clip.Schema.name = "Other";

CORE_VERSION_MAP["0.19.0.dev1"].Clip satisfies 2;
// @ts-expect-error This release is absent from the table.
void CORE_VERSION_MAP["0.19.0"].Clip;
declare const release: string;
if (isCoreRelease(release)) CORE_VERSION_MAP[release].Clip satisfies number;

const channels = Color.red.to_rgba_float_list();
// @ts-expect-error RGBA has four channels.
void channels[4];

bundle.read_otiod("dir", { absolute_media_reference_paths: true });
bundle.read_otioz("archive", { absolute_media_reference_paths: false });
bundle.read_otioz("archive", {
  extract_path: "dir",
  absolute_media_reference_paths: true,
});
// @ts-expect-error Absolute ZIP media paths require an extraction directory.
bundle.read_otioz("archive", { absolute_media_reference_paths: true });
