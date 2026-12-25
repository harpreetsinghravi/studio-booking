package com.example.studiobooking.accounts;

/** Who to write to about a customer's booking. */
public record CustomerContact(String name, String email) {

    @Override
    public String toString() {
        return "CustomerContact";
    }
}
