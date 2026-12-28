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
    createTable($("#apdexTable"), {"supportsControllersDiscrimination": true, "overall": {"data": [0.9981462756993597, 500, 1500, "Total"], "isController": false}, "titles": ["Apdex", "T (Toleration threshold)", "F (Frustration threshold)", "Label"], "items": [{"data": [1.0, 500, 1500, "PROD-items"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-oss"], "isController": false}, {"data": [1.0, 500, 1500, "PROFILE-health"], "isController": false}, {"data": [1.0, 500, 1500, "GATEWAY-health"], "isController": false}, {"data": [1.0, 500, 1500, "CRED-merchants"], "isController": false}, {"data": [1.0, 500, 1500, "DELIVERY-health"], "isController": false}, {"data": [1.0, 500, 1500, "TRADE-health"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-pay"], "isController": false}, {"data": [0.9956140350877193, 500, 1500, "MYSQL-select-1"], "isController": false}, {"data": [1.0, 500, 1500, "ACC-captcha"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-realname"], "isController": false}, {"data": [0.9802631578947368, 500, 1500, "REDIS-ping"], "isController": false}, {"data": [1.0, 500, 1500, "STUB-llm"], "isController": false}]}, function(index, item){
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
    createTable($("#statisticsTable"), {"supportsControllersDiscrimination": true, "overall": {"data": ["Total", 2967, 0, 0.0, 22.922817660936996, 1, 2464, 14.0, 39.20000000000027, 57.0, 139.9600000000005, 33.14195076180689, 72.43839204431214, 6.272552000720477], "isController": false}, "titles": ["Label", "#Samples", "FAIL", "Error %", "Average", "Min", "Max", "Median", "90th pct", "95th pct", "99th pct", "Transactions/s", "Received", "Sent"], "items": [{"data": ["PROD-items", 229, 0, 0.0, 68.7554585152838, 32, 320, 56.0, 96.0, 140.5, 311.79999999999995, 2.5861387480378095, 1.2672847448870117, 0.5909731123445775], "isController": false}, {"data": ["STUB-oss", 228, 0, 0.0, 13.065789473684216, 1, 25, 16.0, 17.099999999999994, 20.0, 24.420000000000016, 2.640141733924663, 0.6471441164209869, 0.6394093261848794], "isController": false}, {"data": ["PROFILE-health", 228, 0, 0.0, 4.776315789473679, 2, 37, 4.0, 6.0, 7.0, 27.20000000000016, 2.638003447916787, 0.7803099220169156, 0.5461491513265223], "isController": false}, {"data": ["GATEWAY-health", 228, 0, 0.0, 16.179824561403517, 11, 52, 15.0, 21.0, 22.549999999999983, 43.620000000000175, 2.638278176348068, 0.3503963202962277, 0.56939402048137], "isController": false}, {"data": ["CRED-merchants", 229, 0, 0.0, 25.471615720524014, 10, 472, 20.0, 29.0, 48.0, 155.99999999999977, 2.5736120476511575, 1.4521236338222072, 0.5981637376376714], "isController": false}, {"data": ["DELIVERY-health", 228, 0, 0.0, 12.210526315789474, 2, 350, 4.0, 7.0, 8.549999999999983, 344.6500000000001, 2.63705759888966, 0.7824020862248439, 0.545953331020125], "isController": false}, {"data": ["TRADE-health", 228, 0, 0.0, 5.039473684210524, 3, 30, 4.0, 7.0, 8.549999999999983, 24.230000000000103, 2.636051472373487, 0.7739743028337553, 0.5457450313898234], "isController": false}, {"data": ["STUB-pay", 228, 0, 0.0, 13.513157894736842, 1, 26, 16.0, 20.0, 21.0, 25.0, 2.6393471088730682, 0.6443718527522139, 0.6443718527522139], "isController": false}, {"data": ["MYSQL-select-1", 228, 0, 0.0, 16.504385964912284, 5, 794, 7.0, 9.099999999999994, 13.0, 676.6100000000031, 2.640508645349578, 0.012893108619870986, 0.0], "isController": false}, {"data": ["ACC-captcha", 229, 0, 0.0, 34.7161572052402, 22, 187, 30.0, 52.0, 66.0, 97.69999999999976, 2.5686756177720946, 65.017465539506, 0.5443384854067818], "isController": false}, {"data": ["STUB-realname", 228, 0, 0.0, 12.885964912280706, 1, 39, 16.0, 17.0, 18.0, 21.710000000000008, 2.6392860036811094, 0.5670341023533634, 0.572188957829303], "isController": false}, {"data": ["REDIS-ping", 228, 0, 0.0, 61.42105263157891, 7, 2464, 13.0, 19.0, 23.549999999999983, 2457.71, 2.664111612254913, 0.013008357481713445, 0.0], "isController": false}, {"data": ["STUB-llm", 228, 0, 0.0, 13.192982456140347, 1, 41, 16.0, 17.0, 20.0, 33.520000000000095, 2.639591557937877, 0.6031879146068977, 0.6521647110920732], "isController": false}]}, function(index, item){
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
    createTable($("#top5ErrorsBySamplerTable"), {"supportsControllersDiscrimination": false, "overall": {"data": ["Total", 2967, 0, "", "", "", "", "", "", "", "", "", ""], "isController": false}, "titles": ["Sample", "#Samples", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors", "Error", "#Errors"], "items": [{"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}, {"data": [], "isController": false}]}, function(index, item){
        return item;
    }, [[0, 0]], 0);

});
