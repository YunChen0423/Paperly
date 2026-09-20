"""Install the offline English-to-Chinese model into Paperly's Argos data dir."""

import argostranslate.package as package

installed = package.get_installed_packages()
if not any(item.from_code == "en" and item.to_code == "zh" for item in installed):
    package.update_package_index()
    model = next(item for item in package.get_available_packages() if item.from_code == "en" and item.to_code == "zh")
    package.install_from_path(model.download())

print("Argos en→zh model ready")
