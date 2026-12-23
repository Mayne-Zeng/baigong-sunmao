package dev.baigong.sunmao.health;

interface DependencyProbe {
    enum State { UNCONFIGURED, UP, DOWN }
    State check();
}
