import re
import unittest
from copy import deepcopy

from scripts.reference_customizer_catalog import (
    ASSEMBLY_V2_BODY_CODES,
    BODY_CODES,
    STAGE_MATRIX,
    STAGE_ORDER,
    catalog_fixture,
    catalog_fixture_v2,
    validate_pickup_electronics_compatibility,
    validate_pickup_mounting_compatibility,
    validate_reference_catalog,
)


class ReferenceCustomizerCatalogTests(unittest.TestCase):
    def test_three_bodies_have_exactly_three_distinct_options_per_applicable_stage(self):
        report = validate_reference_catalog()
        fixture = catalog_fixture()

        self.assertEqual(report["body_count"], 3)
        self.assertEqual(report["stage_count_per_body"], len(STAGE_ORDER))
        self.assertEqual(report["choice_count_per_stage"], 3)
        self.assertEqual(set(fixture["stage_matrix"]), set(BODY_CODES))
        for body_code, stages in fixture["stage_matrix"].items():
            self.assertEqual(set(stages), set(STAGE_ORDER), body_code)
            for stage, codes in stages.items():
                with self.subTest(body=body_code, stage=stage):
                    self.assertEqual(len(codes), 3)
                    self.assertEqual(len(set(codes)), 3)

    def test_visible_fichas_use_stable_codes_and_have_no_development_name(self):
        fixture = catalog_fixture()
        visible = (
            *fixture["bodies"],
            *fixture["components"],
            *fixture["reference_only_records"],
        )
        stable_code = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

        for record in visible:
            with self.subTest(code=record["code"]):
                self.assertRegex(record["code"], stable_code)
                self.assertFalse(record["code"].startswith("dev-"))
                self.assertNotIn("development", record["name"].casefold())

    def test_common_mount_profiles_prevent_neck_fret_and_pickup_crossings(self):
        fixture = catalog_fixture()
        components = {item["code"]: item for item in fixture["components"]}
        bodies = {item["code"]: item for item in fixture["bodies"]}

        for body_code, stages in STAGE_MATRIX.items():
            with self.subTest(body=body_code):
                necks = [components[code] for code in stages["neck"]]
                self.assertEqual({neck["fret_count"] for neck in necks}, {22})
                self.assertTrue(all(neck["fret_profile_configurable"] for neck in necks))
                self.assertEqual(
                    {neck["mechanical_profile"] for neck in necks},
                    {bodies[body_code]["mounting_profile"]["neck"]},
                )
                self.assertEqual(
                    {components[code]["mounting_evidence"]["profile"] for code in stages["frets"]},
                    {bodies[body_code]["mounting_profile"]["frets"]},
                )
                self.assertEqual(
                    {components[code]["mounting_evidence"]["profile"] for code in stages["pickup"]},
                    {bodies[body_code]["mounting_profile"]["pickup"]},
                )
                for code in stages["pickup"]:
                    pickup = components[code]
                    self.assertEqual(pickup["pickup_count"], 2)
                    self.assertEqual(
                        {position: data["mounting_profile"] for position, data in pickup["pickup_positions"].items()},
                        bodies[body_code]["pickup_positions"],
                    )
                for pickup_code in stages["pickup"]:
                    for electronics_code in stages["electronics"]:
                        validate_pickup_electronics_compatibility(
                            components[pickup_code], components[electronics_code]
                        )

    def test_pickup_pair_rejects_wrong_route_count_and_circuit_positions(self):
        fixture = catalog_fixture()
        body = fixture["bodies"][0]
        components = {item["code"]: item for item in fixture["components"]}
        pickup = deepcopy(components[STAGE_MATRIX[BODY_CODES[0]]["pickup"][0]])
        pickup["pickup_positions"]["bridge"]["mounting_profile"] = "full-size-humbucker-bridge"

        with self.assertRaisesRegex(ValueError, "bridge pickup profile.*does not match body route"):
            validate_pickup_mounting_compatibility(body, pickup)

        circuit = deepcopy(components[STAGE_MATRIX[BODY_CODES[0]]["electronics"][0]])
        circuit["pickup_count"] = 3
        circuit["pickup_positions"] = ("neck", "middle", "bridge")
        with self.assertRaisesRegex(ValueError, "pickup count.*does not match"):
            validate_pickup_electronics_compatibility(
                components[STAGE_MATRIX[BODY_CODES[0]]["pickup"][0]], circuit
            )

        circuit["pickup_count"] = 2
        with self.assertRaisesRegex(ValueError, "pickup positions.*do not match"):
            validate_pickup_electronics_compatibility(
                components[STAGE_MATRIX[BODY_CODES[0]]["pickup"][0]], circuit
            )

    def test_wrong_bridge_and_three_plus_three_tuners_are_reference_only(self):
        fixture = catalog_fixture()
        reference_only = {item["code"]: item for item in fixture["reference_only_records"]}
        rejected_codes = (
            "reference-gotoh-510t-fe1-two-point-tremolo",
            "reference-gotoh-sg301-three-plus-three",
        )

        selected = {
            code
            for stages in fixture["stage_matrix"].values()
            for choices in stages.values()
            for code in choices
        }
        for code in rejected_codes:
            with self.subTest(code=code):
                self.assertNotIn(code, selected)
                self.assertEqual(reference_only[code]["compatible_body_codes"], [])
                self.assertTrue(reference_only[code]["exclusion_reason"])

    def test_simulated_price_and_stock_values_are_labeled_as_test_data(self):
        fixture = catalog_fixture()

        self.assertEqual(fixture["metadata"]["classification"], "SIMULATED_TEST_FIXTURE")
        self.assertFalse(fixture["metadata"]["commercial_offer"])
        self.assertFalse(fixture["metadata"]["commercial_prices_or_stock_verified"])
        for record in (*fixture["bodies"], *fixture["components"]):
            values = record["test_fixture_values"]
            with self.subTest(code=record["code"]):
                self.assertEqual(values["classification"], "SIMULATED_TEST_FIXTURE")
                self.assertIn("simulated_sale_price_clp", values)
                self.assertIn("simulated_stock_units", values)
                self.assertNotIn("sale_price", record)
                self.assertNotIn("stock", record)

    def test_nine_reference_groups_are_kept_with_source_urls(self):
        fixture = catalog_fixture()

        self.assertEqual(
            set(fixture["source_groups"]),
            {
                "bodies",
                "necks",
                "headstock",
                "frets",
                "pickups",
                "electronics",
                "potentiometers",
                "jacks",
                "bridges",
            },
        )
        for group, sources in fixture["source_groups"].items():
            with self.subTest(group=group):
                self.assertTrue(sources["references"])
                self.assertTrue(all(url.startswith("https://") for url in sources["references"]))


class AssemblyV2FixtureTests(unittest.TestCase):
    def setUp(self):
        self.fixture = catalog_fixture_v2()
        self.assembly = self.fixture["assembly_options"]

    def test_distinct_body_preparations_with_three_visible_candidates_per_stage(self):
        self.assertEqual(self.assembly["version"], 2)
        self.assertEqual(set(self.assembly["options_by_body"]), set(ASSEMBLY_V2_BODY_CODES))
        self.assertTrue(set(ASSEMBLY_V2_BODY_CODES).isdisjoint(BODY_CODES))
        self.assertNotIn("assembly_options", catalog_fixture())
        self.assertEqual({body["body_shape"] for body in self.fixture["bodies"]}, {"strat", "tele", "jazzmaster"})
        self.assertTrue(all(body["preparation"]["physical_confirmation_pending"] for body in self.fixture["bodies"]))
        components = {item["code"]: item for item in self.fixture["components"]}
        listed_codes = set()
        for body, stages in self.assembly["options_by_body"].items():
            self.assertEqual(tuple(stages), STAGE_ORDER)
            for stage, codes in stages.items():
                with self.subTest(body=body, stage=stage):
                    self.assertEqual(len(codes), 3)
                    self.assertEqual(len(set(codes)), 3)
                    for code in codes:
                        self.assertEqual(components[code]["type"], stage)
                        self.assertTrue(components[code]["visual_feature"])
                        listed_codes.add(code)
        self.assertEqual(listed_codes, set(components))
        for record in (*self.fixture["bodies"], *self.fixture["components"]):
            self.assertRegex(record["code"], r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
            self.assertTrue(record["mounting_evidence"]["sources"])
            self.assertEqual(record["test_fixture_values"]["classification"], "SIMULATED_TEST_FIXTURE")
        self.assertFalse(self.fixture["metadata"]["commercial_offer"])
        for reference in self.fixture["reference_only_records"]:
            self.assertNotIn(reference["code"], listed_codes)
            self.assertIn(reference["substitute_code"], listed_codes)

    def _violations(self, example):
        selections = example["selections"]
        return [
            rule
            for rule in self.assembly["constraints"]
            if rule["body_code"] == example["body_code"]
            and selections.get(rule["category"]) == rule["component_code"]
            and (
                rule["requires_category"] is None
                or selections.get(rule["requires_category"]) not in rule["allowed_codes"]
            )
        ]

    def test_complete_examples_cover_each_mountable_option_and_all_three_bodies(self):
        examples = self.fixture["valid_examples"]
        self.assertEqual({case["body_code"] for case in examples}, set(ASSEMBLY_V2_BODY_CODES))
        exercised = set()
        for example in examples:
            body = example["body_code"]
            selections = example["selections"]
            self.assertEqual(tuple(selections), STAGE_ORDER)
            for stage, code in selections.items():
                self.assertIn(code, self.assembly["options_by_body"][body][stage])
                exercised.add((body, stage, code))
            self.assertEqual(self._violations(example), [])
        direct_blocks = {
            (rule["body_code"], rule["category"], rule["component_code"])
            for rule in self.assembly["constraints"]
            if rule["requires_category"] is None
        }
        all_choices = {
            (body, stage, code)
            for body, stages in self.assembly["options_by_body"].items()
            for stage, codes in stages.items()
            for code in codes
        }
        self.assertEqual(all_choices - direct_blocks, exercised)
        self.assertEqual(
            {(stage, code) for _, stage, code in all_choices},
            {(stage, code) for _, stage, code in exercised},
        )
        for body, stage, code in sorted(direct_blocks):
            with self.subTest(blocked_body=body, stage=stage, code=code):
                self.assertTrue(
                    any(
                        alternate_body != body and (stage, code) == (alternate_stage, alternate_code)
                        for alternate_body, alternate_stage, alternate_code in exercised
                    )
                )
        for item in self.fixture["components"]:
            compatible = {body for body, stage, code in exercised if (stage, code) == (item["type"], item["code"])}
            self.assertEqual(set(item["compatible_body_codes"]), compatible)

    def test_each_rule_has_one_isolated_negative_case(self):
        cases = self.fixture["negative_examples"]
        self.assertEqual([case["expected_constraint"] for case in cases], self.assembly["constraints"])
        for case in cases:
            rule = case["expected_constraint"]
            with self.subTest(rule=rule):
                self.assertEqual(self._violations(case), [rule])
                if rule["requires_category"] is None:
                    self.assertEqual(rule["allowed_codes"], [])
                else:
                    body_options = self.assembly["options_by_body"][case["body_code"]]
                    self.assertTrue(set(rule["allowed_codes"]) <= set(body_options[rule["requires_category"]]))

    def test_catalog_returns_fresh_nested_data(self):
        self.fixture["bodies"][0]["preparation"].clear()
        self.fixture["valid_examples"][0]["selections"].clear()
        self.assembly["constraints"][0]["allowed_codes"].append("other")
        self.assertTrue(catalog_fixture_v2()["bodies"][0]["preparation"])
        self.assertTrue(catalog_fixture_v2()["valid_examples"][0]["selections"])
        self.assertEqual(catalog_fixture_v2()["assembly_options"]["constraints"][0]["allowed_codes"], [])


if __name__ == "__main__":
    unittest.main()
