package com.example.studiobooking.classes;

import com.example.studiobooking.common.error.BusinessRuleException;
import java.util.Map;

/** FR-62, AC-30.2: 422 capacity-below-booked, with the lowest capacity that would be accepted. */
class CapacityBelowBookedException extends BusinessRuleException {

    private final int booked;

    CapacityBelowBookedException(int booked) {
        super(
                "capacity-below-booked",
                (booked == 1 ? "1 person is booked." : booked + " people are booked.") + " Lowest allowed: " + booked);
        this.booked = booked;
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("lowestAllowed", booked);
    }
}
