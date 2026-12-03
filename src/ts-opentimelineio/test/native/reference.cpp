// SPDX-License-Identifier: Apache-2.0
// Copyright Contributors to the OpenTimelineIO project

#include <opentimelineio/clip.h>
#include <opentimelineio/timeline.h>
#include <opentimelineio/bundle.h>
#include <iostream>
#include <iomanip>
#include <filesystem>

void time_samples();

// Emit the upgraded document and independently computed editorial results.
int main(int argc, char** argv) {
    namespace otio = opentimelineio::OPENTIMELINEIO_VERSION_NS;
    if (argc == 2 && std::string(argv[1]) == "--time") { time_samples(); return 0; }
    if (argc == 4 && std::string(argv[1]) == "--unzip") {
        otio::bundle::ReadOptions options;
        options.extract_path = argv[3];
        otio::ErrorStatus error;
        otio::SerializableObject::Retainer<> object(otio::bundle::read_otioz(argv[2], options, &error));
        if (otio::is_error(error)) std::cerr << error.full_description;
        return object.value ? 0 : 1;
    }
    if (argc != 2 && argc != 4) return 2;
    otio::ErrorStatus status;
    otio::SerializableObject::Retainer<> object(
        otio::SerializableObject::from_json_file(argv[1], &status));
    auto timeline = dynamic_cast<otio::Timeline*>(object.value);
    if (!timeline) {
        std::cerr << status.full_description << std::endl;
        return 1;
    }
    if (argc == 4 && std::string(argv[2]) == "--zip") {
        otio::bundle::WriteOptions options;
        options.relative_media_base_dir = std::filesystem::path(argv[1]).parent_path().string();
        if (!otio::bundle::write_otioz(timeline, argv[3], options, &status)) {
            std::cerr << status.full_description;
            return 1;
        }
        return 0;
    }
    auto time = [](otio::RationalTime t) {
        std::cout << '[' << std::setprecision(17) << t.value() << ',' << t.rate() << ']';
    };
    std::cout << "{\"timeline\":" << timeline->to_json_string(&status, nullptr, 0)
              << ",\"duration\":";
    time(timeline->duration(&status));
    std::cout << ",\"clips\":[";
    bool first = true;
    for (auto clip : timeline->find_clips(&status)) {
        if (!first) std::cout << ',';
        first = false;
        auto range = timeline->range_of_child(clip, &status);
        std::cout << '[';
        time(range.start_time());
        std::cout << ',';
        time(range.duration());
        std::cout << ']';
    }
    std::cout << "]}";
    if (otio::is_error(status)) std::cerr << status.full_description << std::endl;
    return otio::is_error(status) ? 1 : 0;
}
