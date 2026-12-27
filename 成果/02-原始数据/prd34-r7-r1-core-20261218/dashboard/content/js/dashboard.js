/*
   Licensed to the Apache Software Foundation (ASF) under one or more
   contributor license agreements.  See the NOTICE file distributed with
   this work for additional information regarding copyright ownership.
   The ASF licenses this file to You under the Apache License, Version 2.0
   (the "License"); you may not use this file except in compliance with
   the License.  You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/
var showControllersOnly = false;
var seriesFilter = "";
var filtersOnlySampleSeries = true;

/*
 * Add header in statistics table to group metrics by category
 * format
 *
 */
function summaryTableHeader(header) {
    var newRow = header.insertRow(-1);
    newRow.className = "tablesorter-no-sort";
    var cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Requests";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 3;
    cell.innerHTML = "Executions";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 7;
    cell.innerHTML = "Response Times (ms)";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 1;
    cell.innerHTML = "Throughput";
    newRow.appendChild(cell);

    cell = document.createElement('th');
    cell.setAttribute("data-sorter", false);
    cell.colSpan = 2;
    cell.innerHTML = "Network (KB/sec)";
    newRow.appendChild(cell);
}

/*
 * Populates the table identified by id parameter with the specified data and
 * format
 *
 */
function createTable(table, info, formatter, defaultSorts, seriesIndex, headerCreator) {
    var tableRef = table[0];

    // Create header and populate it with data.titles array
    var header = tableRef.createTHead();

    // Call callback is available
    if(headerCreator) {
        headerCreator(header);
    }

    var newRow = header.insertRow(-1);
    for (var index = 0; index < info.titles.length; index++) {
        var cell = document.createElement('th');
        cell.innerHTML = info.titles[index];
        newRow.appendChild(cell);
    }

    var tBody;

    // Create overall body if defined
    if(info.overall){
        tBody = document.createElement('tbody');
        tBody.className = "tablesorter-no-sort";
        tableRef.appendChild(tBody);
        var newRow = tBody.insertRow(-1);
        var data = info.overall.data;
        for(var index=0;index < data.length; index++){
            var cell = newRow.insertCell(-1);
            cell.innerHTML = formatter ? formatter(index, data[index]): data[index];
        }
    }

    // Create regular body
    tBody = document.createElement('tbody');
    tableRef.appendChild(tBody);

    var regexp;
    if(seriesFilter) {
        regexp = new RegExp(seriesFilter, 'i');
    }
    // Populate body with data.items array
    for(var index=0; index < info.items.length; index++){
        var item = info.items[index];
        if((!regexp || filtersOnlySampleSeries && !info.supportsControllersDiscrimination || regexp.test(item.data[seriesIndex]))
                &&
                (!showControllersOnly || !info.supportsControllersDiscrimination || item.isController)){
            if(item.data.length > 0) {
                var newRow = tBody.insertRow(-1);
                for(var col=0; col < item.data.length; col++){
                    var cell = newRow.insertCell(-1);
                    cell.innerHTML = formatter ? formatter(col, item.data[col]) : item.data[col];
                }
            }
        }
    }

    // Add support of columns sort
    table.tablesorter({sortList : defaultSorts});
}

$(document).ready(function() {

    // Customize table sorter default options
    $.extend( $.tablesorter.defaults, {
        theme: 'blue',
        cssInfoBlock: "tablesorter-no-sort",
        widthFixed: true,
        widgets: ['zebra']
    });

    var data = {"OkPercent": 100.0, "KoPercent": 0.0};
    var dataset = [
        {
            "label" : "FAIL",
            "data" : data.KoPercent,
            "color" : "#FF6347"
        },
        {
            "label" : "PASS",
            "data" : data.OkPercent,
            "color" : "#9ACD32"
        }];
    $.plot($("#flot-requests-summary"), dataset, {
        series : {
            pie : {
                show : true,
                radius : 1,
                label : {
                    show : true,
                    radius : 3 / 4,
                    formatter : function(label, series) {
                        return '<div style="font-size:8pt;text-align:center;padding:2px;color:white;">'
                            + label
                            + '<br/>'
                            + Math.round10(series.percent, -2)
                            + '%</div>';
                    },
                    background : {
                        opacity : 0.5,
                        color : '#000'
                    }
                }
            }
        },
        legend : {
            show : true
        }
    });

    // Creates APDEX table
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [0.982521847690387, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [1.0, 500, 1500, "PROD-items"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-oss"], "isController": false}, {"data": [1.0, 500, 1500, "PROFILE-health"], "isController": false}, {"data": [1.0, 500, 1500, "GATEWAY-health"], "isController": false}, {"data": [0.9140625, 500, 1500, "CRED-merchants"], "isController": false}, {"data": [1.0, 500, 1500, "DELIVERY-health"], "isController": false}, {"data": [1.0, 500, 1500, "TRADE-health"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-pay"], "isController": false}, {"data": [0.9333333333333333, 500, 1500, "MYSQL-select-1"], "isController": false}, {"data": [0.9921875, 500, 1500, "ACC-captcha"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-realname"], "isController": false}, {"data": [0.9333333333333333, 500, 1500, "REDIS-ping"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-llm"], "isController": false}]}, function(index, item){
        switch(index){
            case 0:
                item = item.toFixed(3);
                break;
            case 1:
            case 2:
                item = formatDuration(item);
                break;
        }
        return item;
    }, [[0, 0]], 3);

    // Create statistics table
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 801, 0, 0.0, 111.71535580524333, 2, 8316, 16.0, 209.0, 314.9, 1489.2000000000107, 13.597704856808189, 3.370083086475292, 2.583223078326854], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["PROD-items", 64, 0, 0.0, 138.90624999999994, 27, 412, 117.5, 216.5, 316.25, 412.0, 1.113605122583564, 0.33790819500269703, 0.25447617059038474], "isController": false}, {"data": ["STUB-oss", 60, 0, 0.0, 19.88333333333334, 3, 88, 15.0, 49.59999999999998, 74.04999999999993, 88.0, 1.1215582182178438, 0.27491319606706915, 0.27162738097463407], "isController": false}, {"data": ["PROFILE-health", 62, 0, 0.0, 11.467741935483874, 4, 104, 6.0, 22.400000000000006, 45.64999999999995, 104.0, 1.0989984933085173, 0.3250880749800585, 0.22752703181777897], "isController": false}, {"data": ["GATEWAY-health", 62, 0, 0.0, 13.354838709677422, 5, 200, 7.0, 19.0, 30.64999999999995, 200.0, 1.0991738467538914, 0.1502776743608836, 0.23722404309825196], "isController": false}, {"data": ["CRED-merchants", 64, 0, 0.0, 331.03125000000006, 128, 911, 303.5, 564.5, 618.75, 911.0, 1.1083978455516879, 0.6240995620529607, 0.25761590550908364], "isController": false}, {"data": ["DELIVERY-health", 62, 0, 0.0, 15.29032258064516, 4, 123, 6.5, 35.80000000000007, 112.2999999999999, 123.0, 1.0971897784384512, 0.3255208333333333, 0.2271525713173356], "isController": false}, {"data": ["TRADE-health", 63, 0, 0.0, 10.952380952380949, 3, 98, 7.0, 23.400000000000006, 37.39999999999998, 98.0, 1.1032115714635942, 0.32397605439883725, 0.2283992706545722], "isController": false}, {"data": ["STUB-pay", 60, 0, 0.0, 16.733333333333345, 2, 100, 15.5, 27.9, 39.0, 100.0, 1.1215162900241125, 0.2738076879941681, 0.2738076879941681], "isController": false}, {"data": ["MYSQL-select-1", 60, 0, 0.0, 202.33333333333337, 7, 3504, 12.0, 86.39999999999993, 2739.7999999999947, 3504.0, 1.121201928467317, 0.0054746187913443205, 0.0], "isController": false}, {"data": ["ACC-captcha", 64, 0, 0.0, 70.90624999999999, 14, 586, 26.0, 115.5, 220.0, 586.0, 1.108993242072431, 0.3952615989429908, 0.23501126321261478], "isController": false}, {"data": ["STUB-realname", 60, 0, 0.0, 18.916666666666664, 3, 107, 16.0, 35.699999999999996, 40.0, 107.0, 1.1205528060509853, 0.24074376692501634, 0.24293234662433466], "isController": false}, {"data": ["REDIS-ping", 60, 0, 0.0, 586.1999999999998, 12, 8316, 18.5, 107.0, 8311.95, 8316.0, 1.1976286951835367, 0.005847796363200862, 0.0], "isController": false}, {"data": ["STUB-llm", 60, 0, 0.0, 17.483333333333334, 2, 103, 14.0, 38.29999999999999, 40.0, 103.0, 1.1223974409338346, 0.2564853527133958, 0.27731108648072283], "isController": false}]}, function(index, item){
        switch(index){
            // Errors pct
            case 3:
                item = item.toFixed(2) + '%';
                break;
            // Mean
            case 4:
            // Mean
            case 7:
            // Median
            case 8:
            // Percentile 1
            case 9:
            // Percentile 2
            case 10:
            // Percentile 3
            case 11:
            // Throughput
            case 12:
            // Kbytes/s
            case 13:
            // Sent Kbytes/s
                item = item.toFixed(2);
                break;
        }
        return item;
    }, [[0, 0]], 0, summaryTableHeader);

    // Create error table
    createTable($("#errorsTable"), {"supportsControllersDiscrimination": false, "titles": ["Type of error", "Number of errors", "% in errors", "% in all samples"], "items": []}, function(index, item){
        switch(index){
            case 2:
            case 3:
                item = item.toFixed(2) + '%';
                break;
        }
        return item;
    }, [[1, 1]]);

        // Create top5 errors by sampler
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 801, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});
