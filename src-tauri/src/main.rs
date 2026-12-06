// Evita la consola extra en Windows en las versiones publicadas. NO QUITAR.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  playtrail_lib::run();
}
