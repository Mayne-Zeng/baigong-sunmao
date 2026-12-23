package cn.mayne.sunmao.health;

interface DependencyProbe {
    enum State { UNCONFIGURED, UP, DOWN }
    State check();
}
