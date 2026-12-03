// SPDX-License-Identifier: Apache-2.0
// Copyright Contributors to the OpenTimelineIO project

#include <opentime/rationalTime.h>
#include <iostream>
#include <iomanip>

void time_samples() {
    using namespace opentime;
    std::cout << std::setprecision(17);
    for (double rate : {24000./1001, 24., 25., 29.97, 30000./1001, 30., 48000./1001,
                        48., 50., 59.94, 60000./1001, 60., 120.}) {
        for (double frame : {-1., 0., 0.000001, 1., 11.5, 1798., 1800., 17982., 107892., 2589408.}) {
            RationalTime t(frame, rate);
            ErrorStatus error;
            auto code = t.to_timecode(&error);
            std::cout << "format\t" << rate << '\t' << frame << '\t' << code << '\t'
                      << int(error.outcome) << '\t' << t.to_time_string() << '\n';
        }
        for (const char* input : {"0:12:04", "23:59:59.92", "60", ":01", "0::",
                                  "", "60:00", "00:60", "0:1:2:3", "-3.2", ".5", "1.2.3",
                                  "9007199254740993", "invalid", "01:02:03.04"}) {
            ErrorStatus error;
            auto t = RationalTime::from_time_string(input, rate, &error);
            std::cout << "parse\t" << rate << '\t' << input << '\t' << t.value()
                      << '\t' << t.rate() << '\t' << int(error.outcome) << '\n';
        }
    }
}
